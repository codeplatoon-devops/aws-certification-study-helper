import {
  CloudWatchClient,
  DescribeAlarmsCommand,
  GetMetricDataCommand,
  type MetricDataQuery,
} from '@aws-sdk/client-cloudwatch'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  IdentitystoreClient,
  ListUsersCommand,
} from '@aws-sdk/client-identitystore'
import {
  DynamoDBDocumentClient,
  ScanCommand,
} from '@aws-sdk/lib-dynamodb'
import type { BankIdentity } from '../../../shared/bankReview.ts'
import {
  ALARM_PREFIX,
  buildHealthReport,
  latestMetricValue,
  sumMetricValues,
  type MetricPoint,
} from '../../../shared/cohortHealth.ts'
import { directoryDisplayNameFromUser } from '../../../shared/identityStoreDisplayName.ts'
import {
  buildCohortReport,
  isCohortReporter,
  projectAttemptRow,
  projectProfileRow,
  studentOnlyFacts,
} from '../../../shared/cohortReport.ts'
import { METRIC_NAMESPACE } from '../shared/metrics.ts'
import { isOfficialBankAttempt } from '../../../shared/readiness.ts'

type AppSyncEvent = {
  fieldName?: string
  info?: { fieldName?: string }
  identity?: BankIdentity | null
}

const client = DynamoDBDocumentClient.from(new DynamoDBClient({}))
const cloudwatch = new CloudWatchClient({})
const identitystore = new IdentitystoreClient({})
const HEALTH_WINDOW_MS = 8 * 60 * 60 * 1000
const HEALTH_PERIOD_SEC = 300

function fieldName(event: AppSyncEvent): string {
  return event.info?.fieldName ?? event.fieldName ?? ''
}

function tableName(envName: string): string {
  const name = process.env[envName]?.trim()
  if (!name) throw new Error('Cohort report is temporarily unavailable.')
  return name
}

async function scanOfficialAttempts(): Promise<Record<string, unknown>[]> {
  const items: Record<string, unknown>[] = []
  let startKey: Record<string, unknown> | undefined
  do {
    const page = await client.send(
      new ScanCommand({
        TableName: tableName('ATTEMPT_TABLE_NAME'),
        ProjectionExpression:
          '#owner, scorePercent, #scope, topicsJson, completedAt, payloadJson',
        ExpressionAttributeNames: { '#owner': 'owner', '#scope': 'scope' },
        ExclusiveStartKey: startKey,
      }),
    )
    for (const item of page.Items ?? []) {
      if (isOfficialBankAttempt({ payloadJson: typeof item.payloadJson === 'string' ? item.payloadJson : null })) {
        items.push(item)
      }
    }
    startKey = page.LastEvaluatedKey
  } while (startKey)
  return items
}

async function directoryNamesByUsername(): Promise<Record<string, string>> {
  const storeId = process.env.IDENTITY_STORE_ID?.trim()
  if (!storeId) return {}
  const names: Record<string, string> = {}
  let nextToken: string | undefined
  try {
    do {
      const page = await identitystore.send(
        new ListUsersCommand({
          IdentityStoreId: storeId,
          NextToken: nextToken,
        }),
      )
      for (const user of page.Users ?? []) {
        const username = user.UserName?.trim().toLowerCase()
        const name = directoryDisplayNameFromUser(user)
        if (username && name) names[username] = name
      }
      nextToken = page.NextToken
    } while (nextToken)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error('cohort directory name lookup failed', { message })
  }
  return names
}

async function scanProfiles(): Promise<Record<string, unknown>[]> {
  const items: Record<string, unknown>[] = []
  let startKey: Record<string, unknown> | undefined
  do {
    const page = await client.send(
      new ScanCommand({
        TableName: tableName('STUDENT_PROFILE_TABLE_NAME'),
        ProjectionExpression: '#owner, preferredName, updatedAt',
        ExpressionAttributeNames: { '#owner': 'owner' },
        ExclusiveStartKey: startKey,
      }),
    )
    for (const item of page.Items ?? []) items.push(item)
    startKey = page.LastEvaluatedKey
  } while (startKey)
  return items
}

async function scanBankDomainTags(): Promise<
  Array<{ id: string; cert: string; domainNumber: number | null }>
> {
  const items: Array<{ id: string; cert: string; domainNumber: number | null }> = []
  let startKey: Record<string, unknown> | undefined
  do {
    const page = await client.send(
      new ScanCommand({
        TableName: tableName('BANK_ITEM_TABLE_NAME'),
        ProjectionExpression: 'id, cert, domainNumber',
        ExclusiveStartKey: startKey,
      }),
    )
    for (const item of page.Items ?? []) {
      const id = typeof item.id === 'string' ? item.id.trim() : ''
      const cert = typeof item.cert === 'string' ? item.cert.trim() : ''
      if (!id || (cert !== 'clf' && cert !== 'aif')) continue
      const raw = item.domainNumber
      const domainNumber =
        typeof raw === 'number' && Number.isInteger(raw) ? raw : null
      items.push({ id, cert, domainNumber })
    }
    startKey = page.LastEvaluatedKey
  } while (startKey)
  return items
}

function asPublicError(error: unknown): Error {
  const message =
    error instanceof Error ? error.message : 'Cohort report failed'
  if (
    message.includes('not authorized') ||
    message.includes('AccessDenied') ||
    message.includes('arn:aws') ||
    message.includes('TableName')
  ) {
    return new Error('The cohort report is temporarily unavailable.')
  }
  return error instanceof Error ? error : new Error(message)
}

function envName(name: string): string {
  const value = process.env[name]?.trim()
  if (!value) throw new Error('Cohort report is temporarily unavailable.')
  return value
}

function metricQuery(
  id: string,
  namespace: string,
  metricName: string,
  dimensions: Array<{ Name: string; Value: string }>,
  stat: string,
): MetricDataQuery {
  return {
    Id: id,
    MetricStat: {
      Metric: { Namespace: namespace, MetricName: metricName, Dimensions: dimensions },
      Period: HEALTH_PERIOD_SEC,
      Stat: stat,
    },
    ReturnData: true,
  }
}

function pointsFrom(result: {
  Timestamps?: Date[]
  Values?: number[]
}): MetricPoint[] {
  const timestamps = result.Timestamps ?? []
  const values = result.Values ?? []
  return timestamps.flatMap((stamp, index) => {
    const value = values[index]
    if (!(stamp instanceof Date) || !Number.isFinite(value)) return []
    return [{ timestamp: stamp.toISOString(), value: value as number }]
  })
}

async function loadHealthReport() {
  const end = new Date()
  const start = new Date(end.getTime() - HEALTH_WINDOW_MS)
  const tutorFn = envName('TUTOR_FUNCTION_NAME')
  const bankFn = envName('BANK_FUNCTION_NAME')
  const pretokenFn = envName('PRETOKEN_FUNCTION_NAME')
  const tutorModel = envName('TUTOR_CHAT_MODEL')
  const [alarmPage, metricPage] = await Promise.all([
    cloudwatch.send(
      new DescribeAlarmsCommand({
        AlarmNamePrefix: ALARM_PREFIX,
      }),
    ),
    cloudwatch.send(
      new GetMetricDataCommand({
        StartTime: start,
        EndTime: end,
        MetricDataQueries: [
          metricQuery('tutorInvocations', 'AWS/Lambda', 'Invocations', [{ Name: 'FunctionName', Value: tutorFn }], 'Sum'),
          metricQuery('tutorErrors', 'AWS/Lambda', 'Errors', [{ Name: 'FunctionName', Value: tutorFn }], 'Sum'),
          metricQuery('tutorChatP99Ms', METRIC_NAMESPACE, 'TutorChatLatencyMs', [{ Name: 'Function', Value: 'xai-study' }], 'p99'),
          metricQuery('tutorTimeouts', METRIC_NAMESPACE, 'TutorChatTimeout', [{ Name: 'Function', Value: 'xai-study' }], 'Sum'),
          metricQuery('bankInvocations', 'AWS/Lambda', 'Invocations', [{ Name: 'FunctionName', Value: bankFn }], 'Sum'),
          metricQuery('bankErrors', 'AWS/Lambda', 'Errors', [{ Name: 'FunctionName', Value: bankFn }], 'Sum'),
          metricQuery('bankDrawP99Ms', METRIC_NAMESPACE, 'BankDrawLatencyMs', [{ Name: 'Function', Value: 'bank-review' }], 'p99'),
          metricQuery('currencyRejected', METRIC_NAMESPACE, 'CurrencyRejected', [{ Name: 'Function', Value: 'bank-review' }], 'Sum'),
          metricQuery('pretokenErrors', 'AWS/Lambda', 'Errors', [{ Name: 'FunctionName', Value: pretokenFn }], 'Sum'),
          metricQuery('staffGroupOnStudent', METRIC_NAMESPACE, 'StaffGroupOnStudent', [{ Name: 'Function', Value: 'pre-token-generation' }], 'Sum'),
          metricQuery('directoryLookupFailed', METRIC_NAMESPACE, 'DirectoryLookupFailed', [{ Name: 'Function', Value: 'pre-token-generation' }], 'Sum'),
          metricQuery('staffGroupAddFailed', METRIC_NAMESPACE, 'StaffGroupAddFailed', [{ Name: 'Function', Value: 'pre-token-generation' }], 'Sum'),
          metricQuery('bedrockThrottles', 'AWS/Bedrock', 'InvocationThrottles', [{ Name: 'ModelId', Value: tutorModel }], 'Sum'),
          metricQuery('weeklyQuizSubmitFailed', METRIC_NAMESPACE, 'WeeklyQuizSubmitFailed', [{ Name: 'Function', Value: 'weekly-quiz' }], 'Sum'),
          metricQuery('weeklyQuizGenerationFailed', METRIC_NAMESPACE, 'GenerationJobFailed', [{ Name: 'Function', Value: 'weekly-quiz-generate' }], 'Sum'),
          metricQuery('weeklyQuizInvocations', METRIC_NAMESPACE, 'WeeklyQuizLatencyMs', [{ Name: 'Function', Value: 'weekly-quiz' }], 'SampleCount'),
          metricQuery('weeklyQuizErrors', METRIC_NAMESPACE, 'WeeklyQuizError', [{ Name: 'Function', Value: 'weekly-quiz' }], 'Sum'),
          metricQuery('weeklyQuizGenerateErrors', METRIC_NAMESPACE, 'GenerationJobFailed', [{ Name: 'Function', Value: 'weekly-quiz-generate' }], 'Sum'),
        ],
      }),
    ),
  ])
  const series = new Map(
    (metricPage.MetricDataResults ?? []).map((row) => [row.Id ?? '', pointsFrom(row)]),
  )
  return buildHealthReport({
    generatedAt: end.toISOString(),
    alarms: (alarmPage.MetricAlarms ?? []).map((alarm) => ({
      name: alarm.AlarmName ?? '',
      state: alarm.StateValue ?? 'INSUFFICIENT_DATA',
      description: alarm.AlarmDescription,
    })),
    metrics: {
      tutorInvocations: sumMetricValues(series.get('tutorInvocations') ?? []),
      tutorErrors: sumMetricValues(series.get('tutorErrors') ?? []),
      tutorChatP99Ms: latestMetricValue(series.get('tutorChatP99Ms') ?? []),
      tutorTimeouts: sumMetricValues(series.get('tutorTimeouts') ?? []),
      bankInvocations: sumMetricValues(series.get('bankInvocations') ?? []),
      bankErrors: sumMetricValues(series.get('bankErrors') ?? []),
      bankDrawP99Ms: latestMetricValue(series.get('bankDrawP99Ms') ?? []),
      currencyRejected: sumMetricValues(series.get('currencyRejected') ?? []),
      pretokenErrors: sumMetricValues(series.get('pretokenErrors') ?? []),
      staffGroupOnStudent: sumMetricValues(series.get('staffGroupOnStudent') ?? []),
      directoryLookupFailed: sumMetricValues(series.get('directoryLookupFailed') ?? []),
      staffGroupAddFailed: sumMetricValues(series.get('staffGroupAddFailed') ?? []),
      bedrockThrottles: sumMetricValues(series.get('bedrockThrottles') ?? []),
      weeklyQuizInvocations: sumMetricValues(series.get('weeklyQuizInvocations') ?? []),
      weeklyQuizErrors: sumMetricValues(series.get('weeklyQuizErrors') ?? []),
      weeklyQuizGenerateErrors: sumMetricValues(series.get('weeklyQuizGenerateErrors') ?? []),
      weeklyQuizSubmitFailed: sumMetricValues(series.get('weeklyQuizSubmitFailed') ?? []),
      weeklyQuizGenerationFailed: sumMetricValues(series.get('weeklyQuizGenerationFailed') ?? []),
    },
  })
}

export const handler = async (event: AppSyncEvent) => {
  try {
    const name = fieldName(event)
    if (name !== 'cohortProgressReport' && name !== 'cohortHealthReport') {
      throw new Error(`Unsupported field: ${name || 'unknown'}`)
    }
    if (!isCohortReporter(event.identity)) {
      throw new Error('Only cohort reporters can view this report.')
    }
    if (name === 'cohortHealthReport') {
      return loadHealthReport()
    }
    const [attemptRows, profileRows, directoryNames, bankTags] = await Promise.all([
      scanOfficialAttempts(),
      scanProfiles(),
      directoryNamesByUsername(),
      scanBankDomainTags(),
    ])
    const attempts = attemptRows.flatMap((row) => {
      const fact = projectAttemptRow(row)
      return fact ? [fact] : []
    })
    const profiles = profileRows.flatMap((row) => {
      const fact = projectProfileRow(row)
      return fact ? [fact] : []
    })
    const students = studentOnlyFacts(attempts, profiles)
    return buildCohortReport(
      students.attempts,
      students.profiles,
      new Date(),
      directoryNames,
      bankTags,
    )
  } catch (error) {
    throw asPublicError(error)
  }
}
