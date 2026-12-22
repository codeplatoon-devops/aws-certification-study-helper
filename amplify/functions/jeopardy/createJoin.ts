import { randomUUID } from 'node:crypto'
import { JEOPARDY_ROSTER_CAP } from '../../../shared/jeopardy/constants.ts'
import { assertJoinRateAllowed } from '../../../shared/jeopardy/rateLimit.ts'
import { dedupeDisplayNames } from '../../../shared/jeopardy/displayNames.ts'
import {
  jeopardyJoinDisplayName,
  normalizeBankIdentity,
} from '../../../shared/jeopardy/identityClaims.ts'
import { JeopardyError } from '../../../shared/jeopardy/errors.ts'
import { generateJoinCode, normalizeJoinCode } from '../../../shared/jeopardy/joinCode.ts'
import { hostCannotJoinAsPlayer } from '../../../shared/jeopardy/auth.ts'
import {
  JEOPARDY_TIMER_DEFAULT_ENABLED,
  JEOPARDY_TIMER_DEFAULT_SEC,
} from '../../../shared/jeopardy/timer.ts'
import { coHosts } from './sessionModel.ts'
import type { BankIdentity } from '../../../shared/bankReview.ts'
import { sessionEvent } from './events.ts'
import {
  getJoinCodeMapping,
  getParticipant,
  getSession,
  incrementFailedJoin,
  joinCodeTableName,
  listParticipants,
  participantTableName,
  sessionTableName,
  transact,
  updateParticipantSeen,
} from './repo.ts'
import type { SessionRow } from './sessionModel.ts'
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

export async function createJeopardySession(
  identity: BankIdentity | null | undefined,
  certRaw: string,
) {
  const hostSub = requireSub(identity)
  const cert = certRaw === 'aif' ? 'aif' : certRaw === 'clf' ? 'clf' : null
  if (!cert) throw new Error('cert must be clf or aif')
  const id = randomUUID()
  const createdAt = new Date().toISOString()
  let joinCode = generateJoinCode()
  for (let attempt = 0; attempt < 8; attempt += 1) {
    joinCode = attempt === 0 ? joinCode : generateJoinCode()
    const session: SessionRow = {
      id,
      joinCode,
      hostSub,
      cert,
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
      await transact({
        TransactItems: [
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
        ],
      })
      return sessionEvent(session, 'session_created')
    } catch (error) {
      const message = String(error)
      if (!message.includes('ConditionalCheckFailed')) throw error
    }
  }
  throw new Error('Could not reserve a join code')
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
  if (session.rosterLockedAt && !existing) {
    throw new JeopardyError('ROSTER_LOCKED')
  }
  const roster = await listParticipants(session.id)
  const nowIso = new Date().toISOString()
  if (existing) {
    await updateParticipantSeen(session.id, studentSub, nowIso)
    return sessionEvent(session, 'rejoined')
  }
  if (session.phase !== 'lobby') {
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
  try {
    await transact({
      TransactItems: [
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
      ],
    })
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
    throw error
  }
  return sessionEvent(bumped, 'player_joined')
}