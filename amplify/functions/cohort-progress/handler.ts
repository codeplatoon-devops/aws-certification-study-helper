import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  DynamoDBDocumentClient,
  QueryCommand,
  ScanCommand,
} from '@aws-sdk/lib-dynamodb'
import type { BankIdentity } from '../../../shared/bankReview.ts'
import {
  buildCohortReport,
  isCohortReporter,
  projectAttemptRow,
  projectProfileRow,
} from '../../../shared/cohortReport.ts'
import { OFFICIAL_BANK_SOURCE } from '../../../shared/readiness.ts'

type AppSyncEvent = {
  fieldName?: string
  info?: { fieldName?: string }
  identity?: BankIdentity | null
}

const client = DynamoDBDocumentClient.from(new DynamoDBClient({}))

function fieldName(event: AppSyncEvent): string {
  return event.info?.fieldName ?? event.fieldName ?? ''
}

function tableName(envName: string): string {
  const name = process.env[envName]?.trim()
  if (!name) throw new Error('Cohort report is temporarily unavailable.')
  return name
}

async function queryOfficialAttempts(): Promise<Record<string, unknown>[]> {
  const items: Record<string, unknown>[] = []
  let startKey: Record<string, unknown> | undefined
  do {
    const page = await client.send(
      new QueryCommand({
        TableName: tableName('ATTEMPT_TABLE_NAME'),
        IndexName: tableName('ATTEMPT_SOURCE_INDEX_NAME'),
        KeyConditionExpression: '#source = :source',
        ProjectionExpression:
          '#owner, scorePercent, #scope, topicsJson, completedAt, #source',
        ExpressionAttributeNames: {
          '#owner': 'owner',
          '#scope': 'scope',
          '#source': 'source',
        },
        ExpressionAttributeValues: { ':source': OFFICIAL_BANK_SOURCE },
        ExclusiveStartKey: startKey,
      }),
    )
    for (const item of page.Items ?? []) items.push(item)
    startKey = page.LastEvaluatedKey
  } while (startKey)
  return items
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

export const handler = async (event: AppSyncEvent) => {
  try {
    const name = fieldName(event)
    if (name !== 'cohortProgressReport') {
      throw new Error(`Unsupported field: ${name || 'unknown'}`)
    }
    if (!isCohortReporter(event.identity)) {
      throw new Error('Only cohort reporters can view this report.')
    }
    const [attemptRows, profileRows] = await Promise.all([
      queryOfficialAttempts(),
      scanProfiles(),
    ])
    const attempts = attemptRows.flatMap((row) => {
      const fact = projectAttemptRow(row)
      return fact ? [fact] : []
    })
    const profiles = profileRows.flatMap((row) => {
      const fact = projectProfileRow(row)
      return fact ? [fact] : []
    })
    return buildCohortReport(attempts, profiles)
  } catch (error) {
    throw asPublicError(error)
  }
}
