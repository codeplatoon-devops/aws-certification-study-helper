import type { JeopardyErrorCode } from './constants.ts'

export class JeopardyError extends Error {
  readonly code: JeopardyErrorCode

  constructor(code: JeopardyErrorCode, message?: string) {
    super(message ?? code)
    this.name = 'JeopardyError'
    this.code = code
  }
}

export function isJeopardyErrorCode(value: string): value is JeopardyErrorCode {
  return (
    value === 'ROSTER_LOCKED' ||
    value === 'NOT_ON_ROSTER' ||
    value === 'SESSION_NOT_FOUND' ||
    value === 'SESSION_FINISHED' ||
    value === 'RATE_LIMITED' ||
    value === 'ANSWERS_LOCKED' ||
    value === 'FORBIDDEN' ||
    value === 'STAFF_CANNOT_PLAY' ||
    value === 'STATE_VERSION_CONFLICT'
  )
}