export const JEOPARDY_TIMER_DEFAULT_ENABLED = true
export const JEOPARDY_TIMER_DEFAULT_SEC = 60
export const JEOPARDY_TIMER_MIN_SEC = 10
export const JEOPARDY_TIMER_MAX_SEC = 600

export const JEOPARDY_TIMER_PRESETS_SEC = [30, 60, 90, 120] as const

export function clampJeopardyTimerDurationSec(value: number): number {
  if (!Number.isFinite(value)) return JEOPARDY_TIMER_DEFAULT_SEC
  const rounded = Math.round(value)
  return Math.min(
    JEOPARDY_TIMER_MAX_SEC,
    Math.max(JEOPARDY_TIMER_MIN_SEC, rounded),
  )
}

export function normalizeJeopardyTimerEnabled(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (value === 'true' || value === 1) return true
  if (value === 'false' || value === 0) return false
  return JEOPARDY_TIMER_DEFAULT_ENABLED
}

export function sessionTimerConfig(session: {
  timerEnabled?: boolean
  timerDurationSec?: number
}): { timerEnabled: boolean; timerDurationSec: number } {
  return {
    timerEnabled:
      session.timerEnabled === undefined
        ? JEOPARDY_TIMER_DEFAULT_ENABLED
        : Boolean(session.timerEnabled),
    timerDurationSec: clampJeopardyTimerDurationSec(
      session.timerDurationSec ?? JEOPARDY_TIMER_DEFAULT_SEC,
    ),
  }
}

export function computeRoundEndsAt(
  openedAtIso: string,
  durationSec: number,
): string {
  const opened = Date.parse(openedAtIso)
  const base = Number.isFinite(opened) ? opened : Date.now()
  return new Date(base + durationSec * 1000).toISOString()
}

export function isPastRoundDeadline(
  roundEndsAt: string | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!roundEndsAt?.trim()) return false
  const end = Date.parse(roundEndsAt)
  if (!Number.isFinite(end)) return false
  return nowMs > end
}

export function formatCountdownMmSs(remainingMs: number): string {
  const totalSec = Math.max(0, Math.ceil(remainingMs / 1000))
  const minutes = Math.floor(totalSec / 60)
  const seconds = totalSec % 60
  return `${minutes}:${seconds.toString().padStart(2, '0')}`
}

/** Timer configured but host has not started the countdown yet. */
export function isRoundTimerPaused(
  timerEnabled: boolean,
  durationSec: number,
  roundEndsAt: string | undefined,
): boolean {
  return timerEnabled && durationSec > 0 && !roundEndsAt?.trim()
}

export function isRoundTimerRunning(
  timerEnabled: boolean,
  durationSec: number,
  roundEndsAt: string | undefined,
): boolean {
  return timerEnabled && durationSec > 0 && Boolean(roundEndsAt?.trim())
}