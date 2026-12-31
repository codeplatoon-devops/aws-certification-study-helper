import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  ScanCommand,
} from '@aws-sdk/lib-dynamodb'
import { GetObjectCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3'
import { CURRICULUM_S3_PREFIX } from '../../../../shared/weeklyQuiz/constants.ts'
import { memoryWeeklyQuizStore } from './memoryStore.ts'
import type {
  CohortMemberRow,
  CurriculumWeekRow,
  WeeklyQuizAttemptRow,
  WeeklyQuizJobRow,
  WeeklyQuizQuestionRow,
  WeeklyQuizReleaseRow,
} from './records.ts'

// A finished job clears `error` by setting it to undefined, which DynamoDB rejects by default.
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
})
const s3 = new S3Client({})

function memoryStoreEnabled(): boolean {
  return process.env.WEEKLY_QUIZ_STORE === 'memory'
}

function table(name: string): string {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`${name} is not configured`)
  return value
}

function amplifyItem<T extends object>(
  typename: string,
  row: T,
): T & { __typename: string; createdAt: string; updatedAt: string } {
  const now = new Date().toISOString()
  const stamps = row as T & { createdAt?: string; updatedAt?: string }
  return {
    ...row,
    __typename: typename,
    createdAt: stamps.createdAt ?? now,
    updatedAt: stamps.updatedAt ?? now,
  }
}

async function scanAll<T>(tableName: string): Promise<T[]> {
  const rows: T[] = []
  let start: Record<string, unknown> | undefined
  do {
    const page = await ddb.send(
      new ScanCommand({ TableName: tableName, ExclusiveStartKey: start }),
    )
    rows.push(...((page.Items ?? []) as T[]))
    start = page.LastEvaluatedKey as Record<string, unknown> | undefined
  } while (start)
  return rows
}

export async function putMember(row: CohortMemberRow): Promise<void> {
  if (memoryStoreEnabled()) {
    memoryWeeklyQuizStore.members.set(row.id, row)
    return
  }
  await ddb.send(
    new PutCommand({
      TableName: table('COHORT_MEMBER_TABLE_NAME'),
      Item: amplifyItem('CohortMember', row),
    }),
  )
}

export async function getMember(id: string): Promise<CohortMemberRow | undefined> {
  if (memoryStoreEnabled()) return memoryWeeklyQuizStore.members.get(id)
  const page = await ddb.send(
    new GetCommand({ TableName: table('COHORT_MEMBER_TABLE_NAME'), Key: { id } }),
  )
  return page.Item as CohortMemberRow | undefined
}

export async function listMembers(): Promise<CohortMemberRow[]> {
  if (memoryStoreEnabled()) return [...memoryWeeklyQuizStore.members.values()]
  return scanAll<CohortMemberRow>(table('COHORT_MEMBER_TABLE_NAME'))
}

export async function putWeek(row: CurriculumWeekRow): Promise<void> {
  if (memoryStoreEnabled()) {
    memoryWeeklyQuizStore.weeks.set(row.id, row)
    return
  }
  await ddb.send(
    new PutCommand({
      TableName: table('CURRICULUM_WEEK_TABLE_NAME'),
      Item: amplifyItem('CurriculumWeek', row),
    }),
  )
}

export async function getWeek(id: string): Promise<CurriculumWeekRow | undefined> {
  if (memoryStoreEnabled()) return memoryWeeklyQuizStore.weeks.get(id)
  const page = await ddb.send(
    new GetCommand({ TableName: table('CURRICULUM_WEEK_TABLE_NAME'), Key: { id } }),
  )
  return page.Item as CurriculumWeekRow | undefined
}

export async function putJob(row: WeeklyQuizJobRow): Promise<void> {
  if (memoryStoreEnabled()) {
    memoryWeeklyQuizStore.jobs.set(row.id, row)
    return
  }
  await ddb.send(
    new PutCommand({
      TableName: table('WEEKLY_QUIZ_JOB_TABLE_NAME'),
      Item: amplifyItem('WeeklyQuizJob', row),
    }),
  )
}

export async function getJob(id: string): Promise<WeeklyQuizJobRow | undefined> {
  if (memoryStoreEnabled()) return memoryWeeklyQuizStore.jobs.get(id)
  const page = await ddb.send(
    new GetCommand({ TableName: table('WEEKLY_QUIZ_JOB_TABLE_NAME'), Key: { id } }),
  )
  return page.Item as WeeklyQuizJobRow | undefined
}

export async function listJobs(): Promise<WeeklyQuizJobRow[]> {
  if (memoryStoreEnabled()) return [...memoryWeeklyQuizStore.jobs.values()]
  return scanAll<WeeklyQuizJobRow>(table('WEEKLY_QUIZ_JOB_TABLE_NAME'))
}

export async function putQuestion(row: WeeklyQuizQuestionRow): Promise<void> {
  if (memoryStoreEnabled()) {
    memoryWeeklyQuizStore.questions.set(row.id, row)
    return
  }
  await ddb.send(
    new PutCommand({
      TableName: table('WEEKLY_QUIZ_QUESTION_TABLE_NAME'),
      Item: amplifyItem('WeeklyQuizQuestion', row),
    }),
  )
}

export async function getQuestion(id: string): Promise<WeeklyQuizQuestionRow | undefined> {
  if (memoryStoreEnabled()) return memoryWeeklyQuizStore.questions.get(id)
  const page = await ddb.send(
    new GetCommand({ TableName: table('WEEKLY_QUIZ_QUESTION_TABLE_NAME'), Key: { id } }),
  )
  return page.Item as WeeklyQuizQuestionRow | undefined
}

export async function listQuestions(): Promise<WeeklyQuizQuestionRow[]> {
  if (memoryStoreEnabled()) return [...memoryWeeklyQuizStore.questions.values()]
  return scanAll<WeeklyQuizQuestionRow>(table('WEEKLY_QUIZ_QUESTION_TABLE_NAME'))
}

export async function putRelease(row: WeeklyQuizReleaseRow): Promise<void> {
  if (memoryStoreEnabled()) {
    memoryWeeklyQuizStore.releases.set(row.id, row)
    return
  }
  await ddb.send(
    new PutCommand({
      TableName: table('WEEKLY_QUIZ_RELEASE_TABLE_NAME'),
      Item: amplifyItem('WeeklyQuizRelease', row),
    }),
  )
}

export async function getRelease(id: string): Promise<WeeklyQuizReleaseRow | undefined> {
  if (memoryStoreEnabled()) return memoryWeeklyQuizStore.releases.get(id)
  const page = await ddb.send(
    new GetCommand({ TableName: table('WEEKLY_QUIZ_RELEASE_TABLE_NAME'), Key: { id } }),
  )
  return page.Item as WeeklyQuizReleaseRow | undefined
}

export async function listReleases(): Promise<WeeklyQuizReleaseRow[]> {
  if (memoryStoreEnabled()) return [...memoryWeeklyQuizStore.releases.values()]
  return scanAll<WeeklyQuizReleaseRow>(table('WEEKLY_QUIZ_RELEASE_TABLE_NAME'))
}

export async function putAttempt(row: WeeklyQuizAttemptRow): Promise<void> {
  if (memoryStoreEnabled()) {
    memoryWeeklyQuizStore.attempts.set(row.id, row)
    return
  }
  await ddb.send(
    new PutCommand({
      TableName: table('WEEKLY_QUIZ_ATTEMPT_TABLE_NAME'),
      Item: amplifyItem('WeeklyQuizAttempt', row),
    }),
  )
}

export async function getAttempt(id: string): Promise<WeeklyQuizAttemptRow | undefined> {
  if (memoryStoreEnabled()) return memoryWeeklyQuizStore.attempts.get(id)
  const page = await ddb.send(
    new GetCommand({ TableName: table('WEEKLY_QUIZ_ATTEMPT_TABLE_NAME'), Key: { id } }),
  )
  return page.Item as WeeklyQuizAttemptRow | undefined
}

export async function listAttempts(): Promise<WeeklyQuizAttemptRow[]> {
  if (memoryStoreEnabled()) return [...memoryWeeklyQuizStore.attempts.values()]
  return scanAll<WeeklyQuizAttemptRow>(table('WEEKLY_QUIZ_ATTEMPT_TABLE_NAME'))
}

export async function listCurriculumObjects(
  cohortId: string,
  week: number,
): Promise<Array<{ key: string; relativePath: string }>> {
  if (memoryStoreEnabled()) {
    const prefix = `${cohortId}/${week}/`
    return [...memoryWeeklyQuizStore.curriculumFiles.keys()]
      .filter((key) => key.startsWith(prefix))
      .map((key) => ({ key, relativePath: key.slice(prefix.length) }))
  }
  const bucket = process.env.CURRICULUM_BUCKET?.trim()
  if (!bucket) throw new Error('CURRICULUM_BUCKET is not configured')
  const prefix = `${CURRICULUM_S3_PREFIX}${cohortId}/week-${String(week).padStart(2, '0')}/`
  const keys: Array<{ key: string; relativePath: string }> = []
  let token: string | undefined
  do {
    const page = await s3.send(
      new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }),
    )
    for (const object of page.Contents ?? []) {
      if (!object.Key || object.Key.endsWith('/')) continue
      keys.push({ key: object.Key, relativePath: object.Key.slice(prefix.length) })
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined
  } while (token)
  return keys
}

export async function readCurriculumObject(key: string): Promise<string> {
  if (memoryStoreEnabled()) return memoryWeeklyQuizStore.curriculumFiles.get(key) ?? ''
  if (!key.startsWith(CURRICULUM_S3_PREFIX) || key.includes('..')) {
    throw new Error('Curriculum key is outside the quiz prefix')
  }
  const bucket = process.env.CURRICULUM_BUCKET?.trim()
  if (!bucket) throw new Error('CURRICULUM_BUCKET is not configured')
  const page = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
  return (await page.Body?.transformToString()) ?? ''
}
