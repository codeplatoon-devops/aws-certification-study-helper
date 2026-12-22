import { randomUUID } from 'node:crypto'
import type { BankIdentity } from '../../../shared/bankReview.ts'
import { parseSubList } from '../../../shared/jeopardy/auth.ts'
import { generateDeckSeed } from '../../../shared/jeopardy/deckSeed.ts'
import { JeopardyError } from '../../../shared/jeopardy/errors.ts'
import { isSessionHost } from '../../../shared/jeopardy/auth.ts'
import { pickQualifiersPerRoom } from '../../../shared/jeopardy/tournamentQualifiers.ts'
import {
  JEOPARDY_TIMER_DEFAULT_ENABLED,
  JEOPARDY_TIMER_DEFAULT_SEC,
} from '../../../shared/jeopardy/timer.ts'
import {
  abandonOrphanJeopardySession,
  createJeopardySessionRecord,
  HEAT_ROOM_CAPACITY_ERROR,
} from './createJoin.ts'
import { requireSub } from './identity.ts'
import {
  getTournament,
  putTournament,
  getTournamentEntry,
  putTournamentEntry,
  listTournamentEntries,
  listSessionsByTournamentId,
  listParticipants,
  putParticipant,
  transact,
  getSession,
  participantTableName,
  sessionTableName,
  tournamentTableName,
} from './repo.ts'
import type { SessionRow, TournamentRow } from './sessionModel.ts'
import { coHosts, finalistSubs, roomRole } from './sessionModel.ts'
import { liveAccuracyForParticipant } from './tournamentHeatStats.ts'

function requireLeadHost(
  identity: BankIdentity | null | undefined,
  tournament: TournamentRow,
): string {
  const sub = requireSub(identity)
  if (!isTournamentLeadHost(identity, tournament)) {
    throw new JeopardyError('FORBIDDEN')
  }
  return sub
}

export function isTournamentLeadHost(
  identity: BankIdentity | null | undefined,
  tournament: TournamentRow,
): boolean {
  return isSessionHost(
    identity,
    tournament.leadHostSub,
    parseSubList(tournament.coHostSubsJson),
  )
}

function canSeeHeatRoomJoinCode(
  identity: BankIdentity | null | undefined,
  tournament: TournamentRow,
  session: SessionRow,
): boolean {
  const sub = requireSub(identity)
  if (isTournamentLeadHost(identity, tournament)) return true
  const hostSub = session.taSub ?? session.hostSub
  return sub === hostSub
}

function coHostsForHeatRoom(
  tournament: TournamentRow,
  leadHostSub: string,
): string[] {
  const extra = parseSubList(tournament.coHostSubsJson)
  const set = new Set<string>([leadHostSub, ...extra])
  return [...set]
}

export async function createJeopardyTournament(
  identity: BankIdentity | null | undefined,
  args: Record<string, unknown>,
) {
  const leadHostSub = requireSub(identity)
  const title =
    typeof args.title === 'string' && args.title.trim()
      ? args.title.trim()
      : 'TA Tournament'
  const certRaw = typeof args.cert === 'string' ? args.cert : 'clf'
  const cert = certRaw === 'aif' ? 'aif' : 'clf'
  const advancePerRoom =
    typeof args.advancePerRoom === 'number' && args.advancePerRoom > 0
      ? Math.floor(args.advancePerRoom)
      : 2
  const deckModeRaw =
    typeof args.deckMode === 'string' ? args.deckMode : 'mirrored'
  const deckMode =
    deckModeRaw === 'distinct' || deckModeRaw === 'shared' ? deckModeRaw : 'mirrored'
  const roomCount =
    typeof args.roomCount === 'number' && args.roomCount > 0
      ? Math.floor(args.roomCount)
      : 4
  const now = new Date().toISOString()
  const row: TournamentRow = {
    id: randomUUID(),
    title,
    cert,
    leadHostSub,
    status: 'heats',
    roomCount,
    advancePerRoom,
    deckMode,
    finalsScoreMode: 'reset',
    spectatorMode: 'live',
    deckSeed: generateDeckSeed(),
    heatRoomsOpened: 0,
    stateVersion: 0,
    createdAt: now,
    updatedAt: now,
  }
  await putTournament(row)
  return { tournamentId: row.id, deckSeed: row.deckSeed, status: row.status }
}

export async function createTournamentRoom(
  identity: BankIdentity | null | undefined,
  args: Record<string, unknown>,
) {
  const tournamentId = String(args.tournamentId ?? '').trim()
  const roomLabel =
    typeof args.roomLabel === 'string' && args.roomLabel.trim()
      ? args.roomLabel.trim()
      : 'Heat room'
  const taSubArg =
    typeof args.taSub === 'string' && args.taSub.trim()
      ? args.taSub.trim()
      : undefined
  const tournament = await getTournament(tournamentId)
  if (!tournament) throw new JeopardyError('SESSION_NOT_FOUND', 'Tournament not found')
  requireLeadHost(identity, tournament)
  const hostSub = taSubArg ?? tournament.leadHostSub
  const taSub = taSubArg
  const opened = tournament.heatRoomsOpened ?? 0
  if (opened >= tournament.roomCount) {
    throw new Error(HEAT_ROOM_CAPACITY_ERROR)
  }
  const coHostSubsJson = JSON.stringify(
    coHostsForHeatRoom(tournament, tournament.leadHostSub),
  )
  const now = new Date().toISOString()
  const session = await createJeopardySessionRecord(
    {
      hostSub,
      cert: tournament.cert,
      coHostSubsJson,
      tournamentId,
      roomRole: 'heat',
      roomLabel,
      taSub,
      deckSeed: tournament.deckSeed,
      deckMode: tournament.deckMode,
    },
    [
      {
        Update: {
          TableName: tournamentTableName(),
          Key: { id: tournamentId },
          UpdateExpression:
            'SET heatRoomsOpened = if_not_exists(heatRoomsOpened, :zero) + :one, updatedAt = :now, stateVersion = stateVersion + :one',
          ConditionExpression:
            '(attribute_not_exists(heatRoomsOpened) OR heatRoomsOpened < roomCount)',
          ExpressionAttributeValues: {
            ':zero': 0,
            ':one': 1,
            ':now': now,
          },
        },
      },
    ],
  )
  return {
    tournamentId,
    sessionId: session.id,
    joinCode: session.joinCode,
    roomLabel,
    taSub,
  }
}

export async function claimTournamentRoom(
  identity: BankIdentity | null | undefined,
  args: Record<string, unknown>,
) {
  const tournamentId = String(args.tournamentId ?? '').trim()
  const sessionId = String(args.sessionId ?? '').trim()
  const taSub = requireSub(identity)
  const tournament = await getTournament(tournamentId)
  if (!tournament) throw new JeopardyError('SESSION_NOT_FOUND', 'Tournament not found')
  const session = await getSession(sessionId)
  if (!session || session.tournamentId !== tournamentId || roomRole(session) !== 'heat') {
    throw new JeopardyError('SESSION_NOT_FOUND')
  }
  const assignedTaSub = session.taSub?.trim() || undefined
  const lead = isTournamentLeadHost(identity, tournament)
  if (!assignedTaSub && lead) {
    throw new JeopardyError(
      'FORBIDDEN',
      'Lead host cannot claim TA heat rooms; wait for a TA to claim',
    )
  }
  if (assignedTaSub) {
    if (assignedTaSub === taSub) {
      return { sessionId, taSub, joinCode: session.joinCode }
    }
    if (!lead) {
      throw new JeopardyError(
        'FORBIDDEN',
        'This heat room is already assigned to another TA',
      )
    }
  }
  const coHostSubsJson = JSON.stringify(
    coHostsForHeatRoom(tournament, tournament.leadHostSub),
  )
  const next: SessionRow = {
    ...session,
    hostSub: taSub,
    taSub,
    coHostSubsJson,
    stateVersion: session.stateVersion + 1,
  }
  await transact({
    TransactItems: [
      {
        Update: {
          TableName: sessionTableName(),
          Key: { id: sessionId },
          UpdateExpression:
            'SET hostSub = :ta, taSub = :ta, coHostSubsJson = :cohosts, stateVersion = :next',
          ConditionExpression: 'stateVersion = :expected',
          ExpressionAttributeValues: {
            ':ta': taSub,
            ':cohosts': coHostSubsJson,
            ':next': next.stateVersion,
            ':expected': session.stateVersion,
          },
        },
      },
    ],
  })
  return { sessionId, taSub, joinCode: session.joinCode }
}

export async function refreshTournamentHeatEntries(
  tournamentId: string,
): Promise<void> {
  const tournament = await getTournament(tournamentId)
  if (!tournament) return
  const sessions = (await listSessionsByTournamentId(tournament.id)).filter(
    (s) => roomRole(s) === 'heat',
  )
  for (const session of sessions) {
    const roster = await listParticipants(session.id)
    for (const row of roster) {
      const accuracy = await liveAccuracyForParticipant(session.id, row.studentSub)
      const existing = await getTournamentEntry(tournament.id, row.studentSub)
      if (existing?.heatSessionId && existing.heatSessionId !== session.id) {
        continue
      }
      await putTournamentEntry({
        tournamentId: tournament.id,
        studentSub: row.studentSub,
        displayName: row.displayName,
        heatSessionId: session.id,
        roomLabel: session.roomLabel ?? 'Heat',
        heatScore: row.score,
        heatAnswered: accuracy.answered,
        heatCorrect: accuracy.correct,
        qualified: existing?.qualified ?? false,
        finalsScore: existing?.finalsScore,
        seedRank: existing?.seedRank,
      })
    }
  }
}

export async function getJeopardyTournament(
  identity: BankIdentity | null | undefined,
  tournamentId: string,
) {
  requireSub(identity)
  const tournament = await getTournament(tournamentId)
  if (!tournament) throw new JeopardyError('SESSION_NOT_FOUND', 'Tournament not found')
  await refreshTournamentHeatEntries(tournamentId)
  const tournamentFresh = (await getTournament(tournamentId)) ?? tournament
  const entries = await listTournamentEntries(tournamentId)
  const lead = isTournamentLeadHost(identity, tournament)
  const sessions = await listSessionsByTournamentId(tournamentId)
  const heatRooms = []
  for (const session of sessions.filter((s) => roomRole(s) === 'heat')) {
    const roster = await listParticipants(session.id)
    const assignedTaSub = session.taSub?.trim() || undefined
    heatRooms.push({
      sessionId: session.id,
      roomLabel: session.roomLabel ?? 'Heat',
      joinCode: canSeeHeatRoomJoinCode(identity, tournament, session)
        ? session.joinCode
        : undefined,
      taSub: assignedTaSub ?? session.hostSub,
      taClaimed: Boolean(assignedTaSub),
      status: session.status,
      phase: session.phase,
      playerCount: roster.length,
      stateVersion: session.stateVersion,
    })
  }
  const finalists = parseSubList(tournamentFresh.finalistSubsJson)
  const qualifiedSet = new Set(
    entries.filter((e) => e.qualified).map((e) => e.studentSub),
  )
  const advancePerRoom = tournamentFresh.advancePerRoom
  const leaderboard = [...entries]
    .sort(
      (a, b) =>
        b.heatScore - a.heatScore ||
        (b.heatCorrect / Math.max(1, b.heatAnswered)) -
          (a.heatCorrect / Math.max(1, a.heatAnswered)) ||
        a.displayName.localeCompare(b.displayName),
    )
    .map((row, index) => ({
      rank: index + 1,
      studentSub: row.studentSub,
      displayName: row.displayName,
      roomLabel: row.roomLabel ?? '',
      heatScore: row.heatScore,
      accuracyPercent:
        row.heatAnswered > 0
          ? Math.round((row.heatCorrect / row.heatAnswered) * 100)
          : null,
      qualified: row.qualified ?? qualifiedSet.has(row.studentSub),
      advancePerRoom,
    }))
  const finalsSession = tournamentFresh.finalsSessionId
    ? await getSession(tournamentFresh.finalsSessionId)
    : null
  return {
    viewerIsLeadHost: lead,
    tournament: {
      id: tournamentFresh.id,
      title: tournamentFresh.title,
      cert: tournamentFresh.cert,
      status: tournamentFresh.status,
      leadHostSub: tournamentFresh.leadHostSub,
      advancePerRoom: tournamentFresh.advancePerRoom,
      deckMode: tournamentFresh.deckMode,
      deckSeed: lead ? tournamentFresh.deckSeed : undefined,
      finalistCount: finalists.length,
      finalsSessionId: tournamentFresh.finalsSessionId,
      finalsJoinCode: finalsSession?.joinCode,
      championSubs: parseSubList(tournamentFresh.championSubsJson),
    },
    heatRooms,
    aggregateLeaderboard: leaderboard,
  }
}

async function computeQualifiersInternal(tournament: TournamentRow) {
  if (tournament.status === 'finals' || tournament.status === 'finished') {
    throw new JeopardyError(
      'FORBIDDEN',
      'Qualifiers cannot be recomputed after finals open',
    )
  }
  await refreshTournamentHeatEntries(tournament.id)
  const sessions = (await listSessionsByTournamentId(tournament.id)).filter(
    (s) => roomRole(s) === 'heat',
  )
  const qualifiedSubs: string[] = []
  for (const session of sessions) {
    const roster = await listParticipants(session.id)
    const stats = []
    for (const row of roster) {
      const accuracy = await liveAccuracyForParticipant(session.id, row.studentSub)
      stats.push({
        studentSub: row.studentSub,
        heatScore: row.score,
        heatAnswered: accuracy.answered,
        heatCorrect: accuracy.correct,
        displayName: row.displayName,
      })
    }
    qualifiedSubs.push(...pickQualifiersPerRoom(stats, tournament.advancePerRoom))
  }
  const unique = [...new Set(qualifiedSubs)]
  const entries = await listTournamentEntries(tournament.id)
  for (const entry of entries) {
    await putTournamentEntry({
      ...entry,
      qualified: unique.includes(entry.studentSub),
    })
  }
  const now = new Date().toISOString()
  await putTournament({
    ...tournament,
    status: 'grading',
    finalistSubsJson: JSON.stringify(unique),
    updatedAt: now,
    stateVersion: tournament.stateVersion + 1,
  })
  return { finalistSubs: unique, qualifiedCount: unique.length }
}

export async function computeTournamentQualifiers(
  identity: BankIdentity | null | undefined,
  tournamentId: string,
) {
  const tournament = await getTournament(tournamentId)
  if (!tournament) throw new JeopardyError('SESSION_NOT_FOUND', 'Tournament not found')
  requireLeadHost(identity, tournament)
  return computeQualifiersInternal(tournament)
}

export async function closeTournamentHeats(
  identity: BankIdentity | null | undefined,
  tournamentId: string,
) {
  return computeTournamentQualifiers(identity, tournamentId)
}

export async function openTournamentFinals(
  identity: BankIdentity | null | undefined,
  tournamentId: string,
) {
  const tournament = await getTournament(tournamentId)
  if (!tournament) throw new JeopardyError('SESSION_NOT_FOUND', 'Tournament not found')
  requireLeadHost(identity, tournament)
  if (tournament.finalsSessionId) {
    const existingFinals = await getSession(tournament.finalsSessionId)
    const subs = parseSubList(tournament.finalistSubsJson)
    return {
      finalsSessionId: tournament.finalsSessionId,
      joinCode: existingFinals?.joinCode,
      finalistCount: subs.length,
    }
  }
  let finalistSubs = parseSubList(tournament.finalistSubsJson)
  if (finalistSubs.length === 0) {
    const computed = await computeQualifiersInternal(tournament)
    finalistSubs = computed.finalistSubs
    tournament.finalistSubsJson = JSON.stringify(finalistSubs)
  }
  const coHostSubsJson = JSON.stringify(
    coHostsForHeatRoom(tournament, tournament.leadHostSub),
  )
  const session = await createJeopardySessionRecord({
    hostSub: tournament.leadHostSub,
    cert: tournament.cert,
    coHostSubsJson,
    tournamentId,
    roomRole: 'finals',
    roomLabel: 'Main Finals',
    deckSeed: generateDeckSeed(),
    deckMode: 'distinct',
    finalistSubsJson: JSON.stringify(finalistSubs),
  })
  const nowIso = new Date().toISOString()
  const entries = await listTournamentEntries(tournamentId)
  const nameBySub = new Map(entries.map((e) => [e.studentSub, e.displayName]))
  const transactItems = []
  for (const sub of finalistSubs) {
    transactItems.push({
      Put: {
        TableName: participantTableName(),
        Item: {
          sessionId: session.id,
          studentSub: sub,
          displayName: nameBySub.get(sub) ?? 'Finalist',
          score: 0,
          currentStreak: 0,
          bestStreak: 0,
          joinedAt: nowIso,
          lastSeenAt: nowIso,
        },
        ConditionExpression: 'attribute_not_exists(studentSub)',
      },
    })
  }
  transactItems.push({
    Update: {
      TableName: sessionTableName(),
      Key: { id: session.id },
      UpdateExpression: 'SET rosterCount = :count, stateVersion = stateVersion + :one',
      ExpressionAttributeValues: {
        ':count': finalistSubs.length,
        ':one': 1,
      },
    },
  })
  transactItems.push({
    Update: {
      TableName: tournamentTableName(),
      Key: { id: tournamentId },
      UpdateExpression:
        'SET #status = :finals, finalsSessionId = :sid, updatedAt = :now, stateVersion = stateVersion + :one',
      ConditionExpression: 'attribute_not_exists(finalsSessionId)',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: {
        ':finals': 'finals',
        ':sid': session.id,
        ':now': new Date().toISOString(),
        ':one': 1,
      },
    },
  })
  try {
    await transact({ TransactItems: transactItems })
  } catch {
    const latest = await getTournament(tournamentId)
    if (latest?.finalsSessionId) {
      if (latest.finalsSessionId !== session.id) {
        await abandonOrphanJeopardySession(session).catch(() => undefined)
      }
      const existingFinals = await getSession(latest.finalsSessionId)
      const subs = parseSubList(latest.finalistSubsJson)
      return {
        finalsSessionId: latest.finalsSessionId,
        joinCode: existingFinals?.joinCode,
        finalistCount: subs.length,
      }
    }
    await abandonOrphanJeopardySession(session).catch(() => undefined)
    throw new Error('Could not open finals room')
  }
  return {
    finalsSessionId: session.id,
    joinCode: session.joinCode,
    finalistCount: finalistSubs.length,
  }
}

export async function onFinalsSessionFinished(
  session: SessionRow,
  winnerSubsList: string[],
): Promise<void> {
  if (!session.tournamentId || roomRole(session) !== 'finals') return
  const tournament = await getTournament(session.tournamentId)
  if (!tournament) return
  const now = new Date().toISOString()
  await putTournament({
    ...tournament,
    status: 'finished',
    championSubsJson: JSON.stringify(winnerSubsList),
    updatedAt: now,
    stateVersion: tournament.stateVersion + 1,
  })
}

export function isFinalsSpectator(
  session: SessionRow,
  sub: string,
  host: boolean,
  participant: boolean,
): boolean {
  if (host || participant) return false
  if (roomRole(session) !== 'finals') return false
  return !finalistSubs(session).includes(sub)
}