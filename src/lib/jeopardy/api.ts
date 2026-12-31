import { dataClient } from '@/lib/amplifyData'
import type {
  DomainBoardEntry,
  JeopardyEventPing,
  JeopardyViewerState,
  MissedReviewItem,
} from './types.ts'
import { logTimer, logTimerFailure } from '../../../shared/jeopardy/timerLog.ts'
import { parseJeopardyError } from './parseError.ts'

function parseJsonPayload<T>(data: unknown): T {
  const value = typeof data === 'string' ? (JSON.parse(data) as unknown) : data
  return value as T
}

function throwIfErrors(errors: unknown[] | undefined, data: unknown): void {
  if (errors?.length) {
    const code = parseJeopardyError(errors[0])
    if (code) throw new Error(code)
    const first = errors[0] as { message?: string } | undefined
    const fromMessage = parseJeopardyError(first?.message ?? errors[0])
    if (fromMessage) throw new Error(fromMessage)
    throw new Error(String(first?.message ?? 'Request failed'))
  }
  if (data == null) throw new Error('Empty response')
}

function requireFn<T>(fn: T | undefined, label: string): T {
  if (typeof fn !== 'function') {
    throw new Error(`${label} is not available on this backend yet.`)
  }
  return fn
}

export async function fetchJeopardyState(
  sessionId: string,
): Promise<JeopardyViewerState> {
  const getState = requireFn(
    dataClient.queries.getJeopardyState,
    'Jeopardy state',
  )
  const { data, errors } = await getState({
    sessionId,
  })
  throwIfErrors(errors, data)
  return parseJsonPayload<JeopardyViewerState>(data)
}

export async function fetchJeopardyDomainBoard(sessionId: string): Promise<{
  domains: DomainBoardEntry[]
  playedCellKeys: string[]
}> {
  const { data, errors } = await dataClient.queries.getJeopardyDomainBoard({
    sessionId,
  })
  throwIfErrors(errors, data)
  const board = parseJsonPayload<{
    domains?: DomainBoardEntry[]
    playedCellKeys?: string[]
  }>(data)
  return {
    domains: board.domains ?? [],
    playedCellKeys: board.playedCellKeys ?? [],
  }
}

export async function fetchJeopardyMissedReview(
  sessionId: string,
): Promise<{ items: MissedReviewItem[] }> {
  const { data, errors } = await dataClient.queries.getJeopardyMissedReview({
    sessionId,
  })
  throwIfErrors(errors, data)
  const payload = parseJsonPayload<{ items?: MissedReviewItem[] }>(data)
  return { items: payload.items ?? [] }
}

export async function createJeopardySession(
  cert: 'clf' | 'aif',
): Promise<JeopardyEventPing> {
  const create = requireFn(
    dataClient.mutations.createJeopardySession,
    'Jeopardy session create',
  )
  const { data, errors } = await create({
    cert,
  })
  throwIfErrors(errors, data)
  return data as JeopardyEventPing
}

export async function joinJeopardySession(
  joinCode: string,
  displayName?: string,
): Promise<JeopardyEventPing> {
  const join = requireFn(
    dataClient.mutations.joinJeopardySession,
    'Jeopardy join',
  )
  const { data, errors } = await join({
    joinCode,
    ...(displayName?.trim() ? { displayName: displayName.trim() } : {}),
  })
  throwIfErrors(errors, data)
  return data as JeopardyEventPing
}

export async function setJeopardyRoundSetup(input: {
  sessionId: string
  domainNumber: number
  tierIndex: number
  pointValue?: number
  expectedStateVersion: number
}): Promise<JeopardyEventPing> {
  const { data, errors } = await dataClient.mutations.setJeopardyRoundSetup(input)
  throwIfErrors(errors, data)
  return data as JeopardyEventPing
}

export async function advanceJeopardySession(input: {
  sessionId: string
  action: string
  expectedStateVersion: number
  domainNumber?: number
  tierIndex?: number
  pointValue?: number
}): Promise<JeopardyEventPing> {
  const isTimerStart = input.action === 'startTimer'
  if (isTimerStart) {
    logTimer('info', 'advanceJeopardySession.startTimer', 'request', {
      sessionId: input.sessionId,
      expectedStateVersion: input.expectedStateVersion,
    })
  }
  try {
    const { data, errors } = await dataClient.mutations.advanceJeopardySession(input)
    throwIfErrors(errors, data)
    if (isTimerStart) {
      logTimer('info', 'advanceJeopardySession.startTimer', 'started', {
        sessionId: input.sessionId,
        expectedStateVersion: input.expectedStateVersion,
      })
    }
    return data as JeopardyEventPing
  } catch (err) {
    if (isTimerStart) {
      logTimerFailure('advanceJeopardySession.startTimer', err, {
        sessionId: input.sessionId,
        expectedStateVersion: input.expectedStateVersion,
      })
    }
    throw err
  }
}

export async function submitJeopardyAnswer(input: {
  sessionId: string
  answerIndexesJson: string
}): Promise<JeopardyEventPing> {
  const { data, errors } = await dataClient.mutations.submitJeopardyAnswer(input)
  throwIfErrors(errors, data)
  return data as JeopardyEventPing
}

export async function configureJeopardyTimer(input: {
  sessionId: string
  timerEnabled?: boolean
  timerDurationSec?: number
  expectedStateVersion: number
}): Promise<JeopardyEventPing> {
  const configure = requireFn(
    dataClient.mutations.configureJeopardyTimer,
    'Jeopardy timer settings',
  )
  logTimer('info', 'configureJeopardyTimer', 'request', {
    sessionId: input.sessionId,
    timerEnabled: input.timerEnabled,
    timerDurationSec: input.timerDurationSec,
    expectedStateVersion: input.expectedStateVersion,
  })
  try {
    const { data, errors } = await configure(input)
    throwIfErrors(errors, data)
    logTimer('info', 'configureJeopardyTimer', 'saved', {
      sessionId: input.sessionId,
      timerEnabled: input.timerEnabled,
      timerDurationSec: input.timerDurationSec,
      expectedStateVersion: input.expectedStateVersion,
    })
    return data as JeopardyEventPing
  } catch (err) {
    logTimerFailure('configureJeopardyTimer', err, {
      sessionId: input.sessionId,
      timerEnabled: input.timerEnabled,
      timerDurationSec: input.timerDurationSec,
      expectedStateVersion: input.expectedStateVersion,
    })
    throw err
  }
}

export async function flagJeopardyQuestion(input: {
  sessionId: string
  note?: string
  expectedStateVersion: number
}): Promise<JeopardyEventPing> {
  const flag = requireFn(
    dataClient.mutations.flagJeopardyQuestion,
    'Jeopardy question flag',
  )
  const { data, errors } = await flag(input)
  throwIfErrors(errors, data)
  return data as JeopardyEventPing
}

export async function renameJeopardyParticipant(input: {
  sessionId: string
  studentSub: string
  displayName?: string
  hidden?: boolean
  expectedStateVersion: number
}): Promise<JeopardyEventPing> {
  const { data, errors } = await dataClient.mutations.renameJeopardyParticipant(
    input,
  )
  throwIfErrors(errors, data)
  return data as JeopardyEventPing
}

export type JeopardyTournamentHub = {
  viewerIsLeadHost: boolean
  tournament: {
    id: string
    title: string
    cert: 'clf' | 'aif'
    status: string
    leadHostSub: string
    advancePerRoom: number
    deckMode: string
    deckSeed: string
    finalistCount: number
    finalsSessionId?: string
    finalsJoinCode?: string
    championSubs: string[]
  }
  heatRooms: Array<{
    sessionId: string
    roomLabel: string
    joinCode?: string
    taSub: string
    taClaimed: boolean
    status: string
    phase: string
    playerCount: number
    stateVersion: number
  }>
  aggregateLeaderboard: Array<{
    rank: number
    studentSub: string
    displayName: string
    roomLabel: string
    heatScore: number
    accuracyPercent: number | null
    qualified: boolean
    advancePerRoom: number
  }>
}

export async function createJeopardyTournament(input: {
  title: string
  cert: 'clf' | 'aif'
  advancePerRoom?: number
  deckMode?: string
  roomCount?: number
}): Promise<{ tournamentId: string }> {
  const create = requireFn(
    dataClient.mutations.createJeopardyTournament,
    'Jeopardy tournament create',
  )
  const { data, errors } = await create(input)
  throwIfErrors(errors, data)
  const payload = parseJsonPayload<{ tournamentId?: string }>(data)
  if (!payload.tournamentId) throw new Error('Missing tournamentId')
  return { tournamentId: payload.tournamentId }
}

export async function claimTournamentRoom(input: {
  tournamentId: string
  sessionId: string
}): Promise<{ sessionId: string; taSub: string; joinCode?: string }> {
  const claim = requireFn(
    dataClient.mutations.claimTournamentRoom,
    'Claim tournament heat room',
  )
  const { data, errors } = await claim(input)
  throwIfErrors(errors, data)
  return parseJsonPayload(data)
}

export async function createTournamentRoom(input: {
  tournamentId: string
  roomLabel: string
  taSub?: string
}): Promise<{ sessionId: string; joinCode?: string }> {
  const create = requireFn(
    dataClient.mutations.createTournamentRoom,
    'Tournament heat room',
  )
  const { data, errors } = await create(input)
  throwIfErrors(errors, data)
  return parseJsonPayload(data)
}

export async function fetchJeopardyTournament(
  tournamentId: string,
): Promise<JeopardyTournamentHub> {
  const get = requireFn(
    dataClient.queries.getJeopardyTournament,
    'Jeopardy tournament',
  )
  const { data, errors } = await get({ tournamentId })
  throwIfErrors(errors, data)
  return parseJsonPayload<JeopardyTournamentHub>(data)
}

export async function computeTournamentQualifiers(
  tournamentId: string,
): Promise<{ finalistSubs: string[] }> {
  const run = requireFn(
    dataClient.mutations.computeTournamentQualifiers,
    'Tournament qualifiers',
  )
  const { data, errors } = await run({ tournamentId })
  throwIfErrors(errors, data)
  return parseJsonPayload(data)
}

export async function openTournamentFinals(
  tournamentId: string,
): Promise<{ finalsSessionId: string; joinCode?: string }> {
  const run = requireFn(
    dataClient.mutations.openTournamentFinals,
    'Tournament finals room',
  )
  const { data, errors } = await run({ tournamentId })
  throwIfErrors(errors, data)
  return parseJsonPayload(data)
}

export function subscribeJeopardySession(
  sessionId: string,
  onPing: (ping: JeopardyEventPing) => void,
  onError?: (error: unknown) => void,
): { unsubscribe: () => void } {
  const subscribe = dataClient.subscriptions?.onJeopardySessionEvent
  if (typeof subscribe !== 'function') {
    throw new Error('Jeopardy live updates are not available on this backend yet.')
  }
  const sub = subscribe({ sessionId }).subscribe({
    next: (payload) => {
      const ping =
        payload && typeof payload === 'object' && 'data' in payload
          ? (payload as { data?: JeopardyEventPing }).data
          : (payload as JeopardyEventPing | undefined)
      if (ping) onPing(ping)
    },
    error: (error) => {
      onError?.(error)
    },
  })
  return { unsubscribe: () => sub.unsubscribe() }
}