import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
  type TransactWriteCommandInput,
} from '@aws-sdk/lib-dynamodb'
import {
  bankIndexName,
  bankTableName,
  joinCodeTableName,
  participantTableName,
  roundTableName,
  sessionTableName,
  sessionTournamentIndexName,
  submissionIndexName,
  submissionTableName,
  tournamentEntryTableName,
  tournamentTableName,
} from './env.ts'

export {
  bankIndexName,
  bankTableName,
  joinCodeTableName,
  participantTableName,
  roundTableName,
  sessionTableName,
  sessionTournamentIndexName,
  submissionIndexName,
  submissionTableName,
  tournamentEntryTableName,
  tournamentTableName,
} from './env.ts'
import type {
  ParticipantRow,
  RoundRow,
  SessionRow,
  SubmissionRow,
  TournamentEntryRow,
  TournamentRow,
} from './sessionModel.ts'
import { roundStudentKey, studentRoundKey } from '../../../shared/jeopardy/roundKeys.ts'
import {
  memoryGetBankRow,
  memoryGetJoinCodeMapping,
  memoryGetJoinRate,
  memoryGetParticipant,
  memoryGetRound,
  memoryGetSession,
  memoryGetSubmission,
  memoryJeopardyBackend,
  memoryListParticipants,
  memoryListRounds,
  memoryPutParticipant,
  memoryPutRound,
  memoryPutSession,
  memoryIncrementFailedJoin,
  memoryQuerySubmissionsForRound,
  memoryQuerySubmissionsForStudent,
  memoryQueryValidBankRows,
  memoryTransact,
  memoryUpdateJoinRate,
  memoryUpdateParticipantSeen,
  memoryGetTournament,
  memoryPutTournament,
  memoryGetTournamentEntry,
  memoryPutTournamentEntry,
  memoryListTournamentEntries,
  memoryListSessionsByTournamentId,
} from './memoryBackend.ts'

const client = DynamoDBDocumentClient.from(new DynamoDBClient({}))

export { client }

export async function getSession(
  id: string,
  consistent = true,
): Promise<SessionRow | null> {
  if (memoryJeopardyBackend()) return memoryGetSession(id)
  const result = await client.send(
    new GetCommand({
      TableName: sessionTableName(),
      Key: { id },
      ConsistentRead: consistent,
    }),
  )
  return (result.Item as SessionRow | undefined) ?? null
}

export async function putSession(item: SessionRow): Promise<void> {
  if (memoryJeopardyBackend()) {
    await memoryPutSession(item)
    return
  }
  await client.send(
    new PutCommand({ TableName: sessionTableName(), Item: item }),
  )
}

export async function transact(
  input: TransactWriteCommandInput,
): Promise<void> {
  if (memoryJeopardyBackend()) {
    await memoryTransact(input)
    return
  }
  await client.send(new TransactWriteCommand(input))
}

export async function getJoinCodeMapping(
  joinCode: string,
): Promise<{ sessionId: string } | null> {
  if (memoryJeopardyBackend()) return memoryGetJoinCodeMapping(joinCode)
  const result = await client.send(
    new GetCommand({
      TableName: joinCodeTableName(),
      Key: { joinCode },
      ConsistentRead: true,
    }),
  )
  if (!result.Item?.sessionId) return null
  return { sessionId: String(result.Item.sessionId) }
}

export async function getParticipant(
  sessionId: string,
  studentSub: string,
): Promise<ParticipantRow | null> {
  if (memoryJeopardyBackend()) {
    return memoryGetParticipant(sessionId, studentSub)
  }
  const result = await client.send(
    new GetCommand({
      TableName: participantTableName(),
      Key: { sessionId, studentSub },
      ConsistentRead: true,
    }),
  )
  return (result.Item as ParticipantRow | undefined) ?? null
}

export async function listParticipants(
  sessionId: string,
): Promise<ParticipantRow[]> {
  if (memoryJeopardyBackend()) return memoryListParticipants(sessionId)
  const items: ParticipantRow[] = []
  let startKey: Record<string, unknown> | undefined
  do {
    const page = await client.send(
      new QueryCommand({
        TableName: participantTableName(),
        KeyConditionExpression: 'sessionId = :sessionId',
        ExpressionAttributeValues: { ':sessionId': sessionId },
        ExclusiveStartKey: startKey,
        ConsistentRead: true,
      }),
    )
    for (const row of page.Items ?? []) {
      items.push(row as ParticipantRow)
    }
    startKey = page.LastEvaluatedKey
  } while (startKey)
  return items
}

export async function putParticipant(row: ParticipantRow): Promise<void> {
  if (memoryJeopardyBackend()) {
    await memoryPutParticipant(row)
    return
  }
  await client.send(
    new PutCommand({ TableName: participantTableName(), Item: row }),
  )
}

export async function getRound(
  sessionId: string,
  roundNumber: number,
): Promise<RoundRow | null> {
  if (memoryJeopardyBackend()) return memoryGetRound(sessionId, roundNumber)
  const result = await client.send(
    new GetCommand({
      TableName: roundTableName(),
      Key: { sessionId, roundNumber },
      ConsistentRead: true,
    }),
  )
  return (result.Item as RoundRow | undefined) ?? null
}

export async function putRound(row: RoundRow): Promise<void> {
  if (memoryJeopardyBackend()) {
    await memoryPutRound(row)
    return
  }
  await client.send(
    new PutCommand({ TableName: roundTableName(), Item: row }),
  )
}

export async function listRounds(sessionId: string): Promise<RoundRow[]> {
  if (memoryJeopardyBackend()) return memoryListRounds(sessionId)
  const items: RoundRow[] = []
  let startKey: Record<string, unknown> | undefined
  do {
    const page = await client.send(
      new QueryCommand({
        TableName: roundTableName(),
        KeyConditionExpression: 'sessionId = :sessionId',
        ExpressionAttributeValues: { ':sessionId': sessionId },
        ExclusiveStartKey: startKey,
        ConsistentRead: true,
      }),
    )
    for (const row of page.Items ?? []) {
      items.push(row as RoundRow)
    }
    startKey = page.LastEvaluatedKey
  } while (startKey)
  return items
}

export async function getSubmission(
  sessionId: string,
  roundNumber: number,
  studentSub: string,
): Promise<SubmissionRow | null> {
  if (memoryJeopardyBackend()) {
    return memoryGetSubmission(sessionId, roundNumber, studentSub)
  }
  const result = await client.send(
    new GetCommand({
      TableName: submissionTableName(),
      Key: {
        sessionId,
        roundStudent: roundStudentKey(roundNumber, studentSub),
      },
      ConsistentRead: true,
    }),
  )
  return (result.Item as SubmissionRow | undefined) ?? null
}

export async function querySubmissionsForRound(
  sessionId: string,
  roundNumber: number,
): Promise<SubmissionRow[]> {
  if (memoryJeopardyBackend()) {
    return memoryQuerySubmissionsForRound(sessionId, roundNumber)
  }
  const prefix = `${String(roundNumber).padStart(4, '0')}#`
  const items: SubmissionRow[] = []
  let startKey: Record<string, unknown> | undefined
  do {
    const page = await client.send(
      new QueryCommand({
        TableName: submissionTableName(),
        KeyConditionExpression:
          'sessionId = :sessionId AND begins_with(roundStudent, :prefix)',
        ExpressionAttributeValues: {
          ':sessionId': sessionId,
          ':prefix': prefix,
        },
        ExclusiveStartKey: startKey,
        ConsistentRead: true,
      }),
    )
    for (const row of page.Items ?? []) {
      items.push(row as SubmissionRow)
    }
    startKey = page.LastEvaluatedKey
  } while (startKey)
  return items
}

export async function querySubmissionsForStudent(
  sessionId: string,
  studentSub: string,
): Promise<SubmissionRow[]> {
  if (memoryJeopardyBackend()) {
    return memoryQuerySubmissionsForStudent(sessionId, studentSub)
  }
  const prefix = `${studentSub}#`
  const items: SubmissionRow[] = []
  let startKey: Record<string, unknown> | undefined
  do {
    const page = await client.send(
      new QueryCommand({
        TableName: submissionTableName(),
        IndexName: submissionIndexName(),
        KeyConditionExpression:
          'sessionId = :sessionId AND begins_with(studentRound, :prefix)',
        ExpressionAttributeValues: {
          ':sessionId': sessionId,
          ':prefix': prefix,
        },
        ExclusiveStartKey: startKey,
      }),
    )
    for (const row of page.Items ?? []) {
      items.push(row as SubmissionRow)
    }
    startKey = page.LastEvaluatedKey
  } while (startKey)
  return items
}

export async function queryValidBankRows(
  cert: 'clf' | 'aif',
): Promise<Record<string, unknown>[]> {
  if (memoryJeopardyBackend()) return memoryQueryValidBankRows(cert)
  const items: Record<string, unknown>[] = []
  let startKey: Record<string, unknown> | undefined
  do {
    const page = await client.send(
      new QueryCommand({
        TableName: bankTableName(),
        IndexName: bankIndexName(),
        KeyConditionExpression: 'cert = :cert AND #status = :status',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: { ':cert': cert, ':status': 'valid' },
        ExclusiveStartKey: startKey,
      }),
    )
    items.push(...(page.Items ?? []))
    startKey = page.LastEvaluatedKey
  } while (startKey)
  return items
}

export async function getBankRow(id: string): Promise<Record<string, unknown> | null> {
  if (memoryJeopardyBackend()) return memoryGetBankRow(id)
  const result = await client.send(
    new GetCommand({
      TableName: bankTableName(),
      Key: { id },
      ConsistentRead: true,
    }),
  )
  return result.Item ?? null
}

export async function updateBankRow(
  id: string,
  patch: Record<string, unknown>,
): Promise<void> {
  if (memoryJeopardyBackend()) {
    const { memoryUpdateBankRow } = await import('./memoryBackend.ts')
    await memoryUpdateBankRow(id, patch)
    return
  }
  const names: Record<string, string> = {}
  const values: Record<string, unknown> = {}
  const parts: string[] = []
  let index = 0
  for (const [key, value] of Object.entries(patch)) {
    const attr = `#k${index}`
    const val = `:v${index}`
    names[attr] = key
    values[val] = value
    parts.push(`${attr} = ${val}`)
    index += 1
  }
  await client.send(
    new UpdateCommand({
      TableName: bankTableName(),
      Key: { id },
      UpdateExpression: `SET ${parts.join(', ')}`,
      ExpressionAttributeNames: names,
      ExpressionAttributeValues: values,
      ConditionExpression: 'attribute_exists(id)',
    }),
  )
}

export async function incrementFailedJoin(
  studentSub: string,
  nowMs: number,
): Promise<{ failedCount: number; windowStart: string }> {
  if (memoryJeopardyBackend()) {
    return memoryIncrementFailedJoin(studentSub, nowMs)
  }
  const { JOIN_RATE_LIMIT_WINDOW_MS } = await import(
    '../../../shared/jeopardy/constants.ts'
  )
  const existing = await getJoinRate(studentSub)
  const windowStartMs = existing ? Date.parse(existing.windowStart) : 0
  const inWindow =
    existing != null && nowMs - windowStartMs < JOIN_RATE_LIMIT_WINDOW_MS
  const nowIso = new Date(nowMs).toISOString()
  if (!inWindow) {
    try {
      await client.send(
        new PutCommand({
          TableName: sessionTableName(),
          Item: {
            id: `join-rate:${studentSub}`,
            failedCount: 1,
            windowStart: nowIso,
            stateVersion: 0,
            createdAt: nowIso,
            hostSub: '_rate',
            cert: 'clf',
            status: 'finished',
            phase: 'finished',
          },
          ConditionExpression:
            'attribute_not_exists(id) OR windowStart < :cutoff',
          ExpressionAttributeValues: {
            ':cutoff': new Date(nowMs - JOIN_RATE_LIMIT_WINDOW_MS).toISOString(),
          },
        }),
      )
      return { failedCount: 1, windowStart: nowIso }
    } catch {
      // Concurrent reset lost the race; fall through to atomic increment.
    }
  }
  const result = await client.send(
    new UpdateCommand({
      TableName: sessionTableName(),
      Key: { id: `join-rate:${studentSub}` },
      UpdateExpression: 'ADD failedCount :one',
      ConditionExpression: 'attribute_exists(id)',
      ExpressionAttributeValues: { ':one': 1 },
      ReturnValues: 'ALL_NEW',
    }),
  )
  return {
    failedCount: Number(result.Attributes?.failedCount ?? 1),
    windowStart: String(result.Attributes?.windowStart ?? nowIso),
  }
}

export async function updateJoinRate(
  studentSub: string,
  failedCount: number,
  windowStart: string,
): Promise<void> {
  if (memoryJeopardyBackend()) {
    await memoryUpdateJoinRate(studentSub, failedCount, windowStart)
    return
  }
  await client.send(
    new PutCommand({
      TableName: sessionTableName(),
      Item: {
        id: `join-rate:${studentSub}`,
        failedCount,
        windowStart,
        stateVersion: 0,
        createdAt: windowStart,
        hostSub: '_rate',
        cert: 'clf',
        status: 'finished',
        phase: 'finished',
      },
    }),
  )
}

export async function getJoinRate(
  studentSub: string,
): Promise<{ failedCount: number; windowStart: string } | null> {
  if (memoryJeopardyBackend()) return memoryGetJoinRate(studentSub)
  const result = await client.send(
    new GetCommand({
      TableName: sessionTableName(),
      Key: { id: `join-rate:${studentSub}` },
      ConsistentRead: true,
    }),
  )
  if (!result.Item) return null
  return {
    failedCount: Number(result.Item.failedCount ?? 0),
    windowStart: String(result.Item.windowStart ?? ''),
  }
}

export function submissionKeys(
  sessionId: string,
  roundNumber: number,
  studentSub: string,
): Pick<SubmissionRow, 'sessionId' | 'roundStudent' | 'studentRound'> {
  return {
    sessionId,
    roundStudent: roundStudentKey(roundNumber, studentSub),
    studentRound: studentRoundKey(studentSub, roundNumber),
  }
}

export async function updateParticipantSeen(
  sessionId: string,
  studentSub: string,
  at: string,
): Promise<void> {
  if (memoryJeopardyBackend()) {
    await memoryUpdateParticipantSeen(sessionId, studentSub, at)
    return
  }
  await client.send(
    new UpdateCommand({
      TableName: participantTableName(),
      Key: { sessionId, studentSub },
      UpdateExpression: 'SET lastSeenAt = :at',
      ExpressionAttributeValues: { ':at': at },
    }),
  )
}

export async function getTournament(id: string): Promise<TournamentRow | null> {
  if (memoryJeopardyBackend()) return memoryGetTournament(id)
  const result = await client.send(
    new GetCommand({
      TableName: tournamentTableName(),
      Key: { id },
      ConsistentRead: true,
    }),
  )
  return (result.Item as TournamentRow | undefined) ?? null
}

export async function putTournament(row: TournamentRow): Promise<void> {
  if (memoryJeopardyBackend()) {
    await memoryPutTournament(row)
    return
  }
  await client.send(
    new PutCommand({ TableName: tournamentTableName(), Item: row }),
  )
}

export async function getTournamentEntry(
  tournamentId: string,
  studentSub: string,
): Promise<TournamentEntryRow | null> {
  if (memoryJeopardyBackend()) {
    return memoryGetTournamentEntry(tournamentId, studentSub)
  }
  const result = await client.send(
    new GetCommand({
      TableName: tournamentEntryTableName(),
      Key: { tournamentId, studentSub },
      ConsistentRead: true,
    }),
  )
  return (result.Item as TournamentEntryRow | undefined) ?? null
}

export async function putTournamentEntry(
  row: TournamentEntryRow,
): Promise<void> {
  if (memoryJeopardyBackend()) {
    await memoryPutTournamentEntry(row)
    return
  }
  await client.send(
    new PutCommand({ TableName: tournamentEntryTableName(), Item: row }),
  )
}

export async function listTournamentEntries(
  tournamentId: string,
): Promise<TournamentEntryRow[]> {
  if (memoryJeopardyBackend()) {
    return memoryListTournamentEntries(tournamentId)
  }
  const items: TournamentEntryRow[] = []
  let startKey: Record<string, unknown> | undefined
  do {
    const page = await client.send(
      new QueryCommand({
        TableName: tournamentEntryTableName(),
        KeyConditionExpression: 'tournamentId = :tid',
        ExpressionAttributeValues: { ':tid': tournamentId },
        ExclusiveStartKey: startKey,
        ConsistentRead: true,
      }),
    )
    for (const row of page.Items ?? []) {
      items.push(row as TournamentEntryRow)
    }
    startKey = page.LastEvaluatedKey
  } while (startKey)
  return items
}

export async function listSessionsByTournamentId(
  tournamentId: string,
): Promise<SessionRow[]> {
  if (memoryJeopardyBackend()) {
    return memoryListSessionsByTournamentId(tournamentId)
  }
  const items: SessionRow[] = []
  let startKey: Record<string, unknown> | undefined
  do {
    const page = await client.send(
      new QueryCommand({
        TableName: sessionTableName(),
        IndexName: sessionTournamentIndexName(),
        KeyConditionExpression: 'tournamentId = :tid',
        ExpressionAttributeValues: { ':tid': tournamentId },
        ExclusiveStartKey: startKey,
      }),
    )
    for (const row of page.Items ?? []) {
      items.push(row as SessionRow)
    }
    startKey = page.LastEvaluatedKey
  } while (startKey)
  return items
}