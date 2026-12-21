export const JEOPARDY_ROSTER_CAP = 45

/** Unambiguous uppercase (no 0/O, 1/I/L). */
export const JOIN_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'

export const JOIN_CODE_LENGTH = 6

export const JOIN_RATE_LIMIT_MAX = 10
export const JOIN_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000

export const DISPLAY_NAME_MAX = 20

/**
 * Pass this as `domainNumber` in `setJeopardyRoundSetup` to pick the Untagged bucket
 * (valid items with no recognizable exam-guide domain).
 */
export const UNTAGGED_DOMAIN_NUMBER = -1

export const JEOPARDY_ERROR_CODES = [
  'ROSTER_LOCKED',
  'NOT_ON_ROSTER',
  'SESSION_NOT_FOUND',
  'SESSION_FINISHED',
  'RATE_LIMITED',
  'ANSWERS_LOCKED',
  'FORBIDDEN',
  'STAFF_CANNOT_PLAY',
  'STATE_VERSION_CONFLICT',
] as const

export type JeopardyErrorCode = (typeof JEOPARDY_ERROR_CODES)[number]

export const SESSION_STATUS = ['lobby', 'active', 'tiebreak', 'finished'] as const
export type SessionStatus = (typeof SESSION_STATUS)[number]

export const SESSION_PHASE = [
  'lobby',
  'setup',
  'open',
  'discuss',
  'reveal',
  'finished',
] as const
export type SessionPhase = (typeof SESSION_PHASE)[number]

export type AdvanceAction =
  | 'start'
  | 'open'
  | 'lock'
  | 'reveal'
  | 'next'
  | 'endGame'
  | 'startTiebreaker'
  | 'declareCoWinners'

export type JeopardyEventPayload = {
  sessionId: string
  stateVersion: number
  phase: SessionPhase
  eventType: string
}