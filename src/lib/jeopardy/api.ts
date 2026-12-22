import { dataClient } from '@/lib/amplifyData'
import type {
  DomainBoardEntry,
  JeopardyEventPing,
  JeopardyViewerState,
  MissedReviewItem,
} from './types.ts'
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
}> {
  const { data, errors } = await dataClient.queries.getJeopardyDomainBoard({
    sessionId,
  })
  throwIfErrors(errors, data)
  const board = parseJsonPayload<{ domains?: DomainBoardEntry[] }>(data)
  return { domains: board.domains ?? [] }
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
  const { data, errors } = await dataClient.mutations.advanceJeopardySession(input)
  throwIfErrors(errors, data)
  return data as JeopardyEventPing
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
  const { data, errors } = await configure(input)
  throwIfErrors(errors, data)
  return data as JeopardyEventPing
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