import { randomUUID } from 'node:crypto'
import { JEOPARDY_ROSTER_CAP } from '../../../shared/jeopardy/constants.ts'
import { assertJoinRateAllowed } from '../../../shared/jeopardy/rateLimit.ts'
import { dedupeDisplayNames } from '../../../shared/jeopardy/displayNames.ts'
import {
  jeopardyJoinDisplayName,
  normalizeBankIdentity,
} from '../../../shared/jeopardy/identityClaims.ts'
import {
  isConditionalCheckFailed,
  isTransactItemConditionalFailure,
} from '../../../shared/jeopardy/dynamoErrors.ts'
import { JeopardyError } from '../../../shared/jeopardy/errors.ts'
import { generateJoinCode, normalizeJoinCode } from '../../../shared/jeopardy/joinCode.ts'
import { hostCannotJoinAsPlayer } from '../../../shared/jeopardy/auth.ts'
import {
  JEOPARDY_TIMER_DEFAULT_ENABLED,
  JEOPARDY_TIMER_DEFAULT_SEC,
} from '../../../shared/jeopardy/timer.ts'
import { coHosts, finalistSubs, roomRole } from './sessionModel.ts'
import type { RoomRole, SessionRow } from './sessionModel.ts'
import {
  assertCanJoinHeatRoom,
  heatTournamentEntryPutItem,
} from './tournamentEntry.ts'
import type { BankIdentity } from '../../../shared/bankReview.ts'
import { sessionEvent } from './events.ts'
import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb'
import {
  getJoinCodeMapping,
  getParticipant,
  getSession,
  getTournament,
  incrementFailedJoin,
  joinCodeTableName,
  listParticipants,
  participantTableName,
  sessionTableName,
  transact,
  updateParticipantSeen,
} from './repo.ts'
import { lookupDirectoryDisplayNameForIdentity } from './directoryLookup.ts'
import { getStudentProfilePreferredName } from './studentProfile.ts'
import { requireSub } from './identity.ts'
import {
  logJeopardyEvent,
  metricJoinFailed,
  metricJoinRateLimited,
} from './observability.ts'

async function recordFailedJoin(studentSub: string, now: number): Promise<void> {
  metricJoinFailed()
  logJeopardyEvent({ action: 'join', outcome: 'failed_attempt' })
  try {
    const next = await incrementFailedJoin(studentSub, now)
    assertJoinRateAllowed(next.failedCount)
  } catch (error) {
    if (error instanceof JeopardyError && error.code === 'RATE_LIMITED') {
      metricJoinRateLimited()
      logJeopardyEvent({ action: 'join', outcome: 'rate_limited' })
    }
    throw error
  }
}

export const HEAT_ROOM_CAPACITY_ERROR = 'Maximum heat rooms reached for this tournament'

export const CREATE_SESSION_JOIN_CODE_ITEM_INDEX = 1

const CREATE_SESSION_BASE_ITEM_COUNT = 2

export function heatCapacityTransactItemIndex(
  extra?: TransactWriteCommandInput['TransactItems'],
): number | null {
  for (let index = 0; index < (extra?.length ?? 0); index += 1) {
    const item = extra![index]!
    if (!('Update' in item) || !item.Update) continue
    if (item.Update.ConditionExpression?.includes('heatRoomsOpened')) {
      return CREATE_SESSION_BASE_ITEM_COUNT + index
    }
  }
  return null
}

function heatRoomCapacityTournamentId(
  extra?: TransactWriteCommandInput['TransactItems'],
): string | null {
  for (const item of extra ?? []) {
    if (!('Update' in item) || !item.Update) continue
    const update = item.Update
    if (!update.TableName?.includes('Tournament')) continue
    const key = update.Key as { id?: string } | undefined
    if (
      key?.id &&
      update.ConditionExpression?.includes('heatRoomsOpened')
    ) {
      return String(key.id)
    }
  }
  return null
}

export async function throwIfHeatRoomCapacityFull(
  extra?: TransactWriteCommandInput['TransactItems'],
): Promise<void> {
  const tournamentId = heatRoomCapacityTournamentId(extra)
  if (!tournamentId) return
  const tournament = await getTournament(tournamentId)
  if (
    tournament &&
    (tournament.heatRoomsOpened ?? 0) >= tournament.roomCount
  ) {
    throw new Error(HEAT_ROOM_CAPACITY_ERROR)
  }
}

export async function resolveCreateSessionRecordTransactFailure(
  error: unknown,
  extraTransactItems?: TransactWriteCommandInput['TransactItems'],
): Promise<void> {
  const capacityIndex = heatCapacityTransactItemIndex(extraTransactItems)
  if (
    capacityIndex != null &&
    isTransactItemConditionalFailure(error, capacityIndex)
  ) {
    throw new Error(HEAT_ROOM_CAPACITY_ERROR)
  }
  if (
    isTransactItemConditionalFailure(
      error,
      CREATE_SESSION_JOIN_CODE_ITEM_INDEX,
    )
  ) {
    return
  }
  if (!isConditionalCheckFailed(error)) throw error
  if (capacityIndex != null) {
    await throwIfHeatRoomCapacityFull(extraTransactItems)
  }
}

export type CreateJeopardySessionRecordInput = {
  hostSub: string
  cert: 'clf' | 'aif'
  coHostSubsJson?: string
  tournamentId?: string
  roomRole?: RoomRole
  roomLabel?: string
  taSub?: string
  deckSeed?: string
  deckMode?: 'mirrored' | 'distinct' | 'shared'
  finalistSubsJson?: string
}

export async function abandonOrphanJeopardySession(
  session: SessionRow,
): Promise<void> {
  const transactItems: NonNullable<TransactWriteCommandInput['TransactItems']> =
    []
  if (session.joinCode) {
    transactItems.push({
      Delete: {
        TableName: joinCodeTableName(),
        Key: { joinCode: session.joinCode },
      },
    })
  }
  transactItems.push({
    Update: {
      TableName: sessionTableName(),
      Key: { id: session.id },
      UpdateExpression:
        'SET #status = :finished, #phase = :finished REMOVE joinCode',
      ExpressionAttributeNames: { '#status': 'status', '#phase': 'phase' },
      ExpressionAttributeValues: { ':finished': 'finished' },
    },
  })
  await transact({ TransactItems: transactItems })
}

export async function createJeopardySessionRecord(
  input: CreateJeopardySessionRecordInput,
  extraTransactItems?: TransactWriteCommandInput['TransactItems'],
): Promise<SessionRow> {
  const id = randomUUID()
  const createdAt = new Date().toISOString()
  let joinCode = generateJoinCode()
  for (let attempt = 0; attempt < 8; attempt += 1) {
    joinCode = attempt === 0 ? joinCode : generateJoinCode()
    const session: SessionRow = {
      id,
      joinCode,
      hostSub: input.hostSub,
      cert: input.cert,
      coHostSubsJson: input.coHostSubsJson,
      tournamentId: input.tournamentId,
      roomRole: input.roomRole ?? 'standalone',
      roomLabel: input.roomLabel,
      taSub: input.taSub,
      deckSeed: input.deckSeed,
      deckMode: input.deckMode,
      finalistSubsJson: input.finalistSubsJson,
      status: 'lobby',
      phase: 'lobby',
      stateVersion: 0,
      rosterCount: 0,
      createdAt,
      usedBankItemIdsJson: '[]',
      timerEnabled: JEOPARDY_TIMER_DEFAULT_ENABLED,
      timerDurationSec: JEOPARDY_TIMER_DEFAULT_SEC,
    }
    try {
      const transactItems: NonNullable<TransactWriteCommandInput['TransactItems']> =
        [
          {
            Put: {
              TableName: sessionTableName(),
              Item: session,
              ConditionExpression: 'attribute_not_exists(id)',
            },
          },
          {
            Put: {
              TableName: joinCodeTableName(),
              Item: { joinCode, sessionId: id, createdAt },
              ConditionExpression: 'attribute_not_exists(joinCode)',
            },
          },
        ]
      if (extraTransactItems?.length) {
        transactItems.push(...extraTransactItems)
      }
      await transact({ TransactItems: transactItems })
      return session
    } catch (error) {
      await resolveCreateSessionRecordTransactFailure(
        error,
        extraTransactItems,
      )
    }
  }
  throw new Error('Could not reserve a join code')
}

export async function createJeopardySession(
  identity: BankIdentity | null | undefined,
  certRaw: string,
) {
  const hostSub = requireSub(identity)
  const cert = certRaw === 'aif' ? 'aif' : certRaw === 'clf' ? 'clf' : null
  if (!cert) throw new Error('cert must be clf or aif')
  const session = await createJeopardySessionRecord({ hostSub, cert })
  return sessionEvent(session, 'session_created')
}

export async function joinJeopardySession(
  identity: BankIdentity | null | undefined,
  joinCodeRaw: string,
  requestedDisplayName?: string | null,
) {
  identity = normalizeBankIdentity(identity)
  const studentSub = requireSub(identity)
  const joinCode = normalizeJoinCode(joinCodeRaw)
  const now = Date.now()
  const mapping = await getJoinCodeMapping(joinCode)
  if (!mapping) {
    await recordFailedJoin(studentSub, now)
    throw new JeopardyError('SESSION_NOT_FOUND')
  }
  const session = await getSession(mapping.sessionId)
  if (!session || session.status === 'finished' || !session.joinCode) {
    await recordFailedJoin(studentSub, now)
    throw new JeopardyError('SESSION_NOT_FOUND')
  }
  if (hostCannotJoinAsPlayer(identity, session.hostSub, coHosts(session))) {
    throw new JeopardyError('HOST_CANNOT_PLAY')
  }
  const existing = await getParticipant(session.id, studentSub)
  const isFinals = roomRole(session) === 'finals'
  if (
    isFinals &&
    !existing &&
    !finalistSubs(session).includes(studentSub)
  ) {
    return sessionEvent(session, 'spectator_joined')
  }
  if (session.rosterLockedAt && !existing) {
    throw new JeopardyError('ROSTER_LOCKED')
  }
  const roster = await listParticipants(session.id)
  const nowIso = new Date().toISOString()
  if (existing) {
    await assertCanJoinHeatRoom(session, studentSub)
    await updateParticipantSeen(session.id, studentSub, nowIso)
    return sessionEvent(session, 'rejoined')
  }
  await assertCanJoinHeatRoom(session, studentSub)
  if (session.phase !== 'lobby' && !(isFinals && finalistSubs(session).includes(studentSub))) {
    throw new JeopardyError('ROSTER_LOCKED')
  }
  if ((session.rosterCount ?? roster.length) >= JEOPARDY_ROSTER_CAP) {
    throw new Error('Roster is full')
  }
  const [profilePreferredName, directoryDisplayName] = await Promise.all([
    getStudentProfilePreferredName(identity),
    lookupDirectoryDisplayNameForIdentity(identity),
  ])
  const names = dedupeDisplayNames([
    ...roster.map((row) => row.displayName),
    jeopardyJoinDisplayName(
      identity,
      roster.length + 1,
      requestedDisplayName,
      profilePreferredName,
      directoryDisplayName,
    ),
  ])
  const displayName = names[names.length - 1] ?? `Student ${roster.length + 1}`
  const bumped: SessionRow = {
    ...session,
    rosterCount: (session.rosterCount ?? roster.length) + 1,
    stateVersion: session.stateVersion + 1,
  }
  const transactItems: NonNullable<TransactWriteCommandInput['TransactItems']> =
    []
  const heatEntry = heatTournamentEntryPutItem(session, studentSub, displayName)
  if (heatEntry) transactItems.push(heatEntry)
  transactItems.push(
    {
      Put: {
        TableName: participantTableName(),
        Item: {
          sessionId: session.id,
          studentSub,
          displayName,
          score: 0,
          currentStreak: 0,
          bestStreak: 0,
          joinedAt: nowIso,
          lastSeenAt: nowIso,
        },
        ConditionExpression: 'attribute_not_exists(studentSub)',
      },
    },
    {
      Update: {
        TableName: sessionTableName(),
        Key: { id: session.id },
        UpdateExpression:
          'SET rosterCount = if_not_exists(rosterCount, :zero) + :one, stateVersion = stateVersion + :one',
        ConditionExpression:
          '#phase = :lobby AND attribute_not_exists(rosterLockedAt) AND (attribute_not_exists(rosterCount) OR rosterCount < :cap)',
        ExpressionAttributeNames: { '#phase': 'phase' },
        ExpressionAttributeValues: {
          ':lobby': 'lobby',
          ':zero': 0,
          ':one': 1,
          ':cap': JEOPARDY_ROSTER_CAP,
        },
      },
    },
  )
  try {
    await transact({ TransactItems: transactItems })
  } catch (error) {
    const again = await getParticipant(session.id, studentSub)
    if (again) {
      await updateParticipantSeen(session.id, studentSub, nowIso)
      return sessionEvent(session, 'rejoined')
    }
    const latest = await getSession(session.id)
    if (latest?.rosterLockedAt || latest?.phase !== 'lobby') {
      throw new JeopardyError('ROSTER_LOCKED')
    }
    if ((latest?.rosterCount ?? 0) >= JEOPARDY_ROSTER_CAP) {
      throw new Error('Roster is full')
    }
    await assertCanJoinHeatRoom(session, studentSub)
    throw error
  }
  return sessionEvent(bumped, 'player_joined')
}