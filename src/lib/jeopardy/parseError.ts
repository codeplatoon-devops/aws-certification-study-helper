import { isJeopardyErrorCode } from '../../../shared/jeopardy/errors.ts'
import type { JeopardyErrorCode } from '../../../shared/jeopardy/constants.ts'

function codeFromMessage(raw: string): JeopardyErrorCode | null {
  const trimmed = raw.trim()
  if (isJeopardyErrorCode(trimmed)) return trimmed
  const token = trimmed.split(':')[0]?.trim() ?? ''
  if (isJeopardyErrorCode(token)) return token
  for (const known of [
    'ROSTER_LOCKED',
    'NOT_ON_ROSTER',
    'SESSION_NOT_FOUND',
    'SESSION_FINISHED',
    'RATE_LIMITED',
    'ANSWERS_LOCKED',
    'FORBIDDEN',
    'HOST_CANNOT_PLAY',
    'STATE_VERSION_CONFLICT',
    'TIMER_NOT_STARTED',
  ] as const) {
    if (trimmed.includes(known)) return known
  }
  const lower = trimmed.toLowerCase()
  if (
    lower.includes('conditionalcheckfailed') ||
    lower.includes('transaction cancelled') ||
    lower.includes('conditional request failed')
  ) {
    return 'STATE_VERSION_CONFLICT'
  }
  return null
}

export function parseJeopardyError(error: unknown): JeopardyErrorCode | null {
  if (!error) return null
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : ''
  const fromMessage = codeFromMessage(message)
  if (fromMessage) return fromMessage
  const nested =
    typeof error === 'object' &&
    error !== null &&
    'errors' in error &&
    Array.isArray((error as { errors: unknown[] }).errors)
      ? (error as { errors: { message?: string }[] }).errors[0]?.message
      : undefined
  return nested ? codeFromMessage(nested) : null
}

export function jeopardyErrorLabel(code: JeopardyErrorCode): string {
  switch (code) {
    case 'ROSTER_LOCKED':
      return 'Game already in progress — roster locked.'
    case 'SESSION_NOT_FOUND':
      return 'No active game found for that code.'
    case 'SESSION_FINISHED':
      return 'This game has finished.'
    case 'RATE_LIMITED':
      return 'Too many join attempts. Please wait and try again.'
    case 'HOST_CANNOT_PLAY':
      return 'You cannot join this game as a player while you are hosting it.'
    case 'NOT_ON_ROSTER':
      return 'You are not on the roster for this game.'
    case 'ANSWERS_LOCKED':
      return 'Answers are locked for this round.'
    case 'FORBIDDEN':
      return 'You do not have permission for that action.'
    case 'STATE_VERSION_CONFLICT':
      return 'The game moved ahead — retry your action.'
    case 'TIMER_NOT_STARTED':
      return 'Waiting for the host to start the timer.'
    default:
      return code
  }
}