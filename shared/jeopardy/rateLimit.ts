import { JOIN_RATE_LIMIT_MAX, JOIN_RATE_LIMIT_WINDOW_MS } from './constants.ts'
import { JeopardyError } from './errors.ts'

export function nextFailedJoinState(
  existing: { failedCount: number; windowStartMs: number } | null,
  nowMs: number,
): { failedCount: number; windowStartMs: number } {
  const inWindow =
    existing != null && nowMs - existing.windowStartMs < JOIN_RATE_LIMIT_WINDOW_MS
  if (!inWindow) {
    return { failedCount: 1, windowStartMs: nowMs }
  }
  return {
    failedCount: existing.failedCount + 1,
    windowStartMs: existing.windowStartMs,
  }
}

export function assertJoinRateAllowed(failedCount: number): void {
  if (failedCount > JOIN_RATE_LIMIT_MAX) {
    throw new JeopardyError('RATE_LIMITED')
  }
}