import { logTimer, logTimerFailure } from './timerLog.ts'

export const JEOPARDY_TIMER_DEFAULT_ENABLED = true
export const JEOPARDY_TIMER_DEFAULT_SEC = 60
export const JEOPARDY_TIMER_MIN_SEC = 10
export const JEOPARDY_TIMER_MAX_SEC = 600

export const JEOPARDY_TIMER_PRESETS_SEC = [30, 60, 90, 120] as const

export function clampJeopardyTimerDurationSec(value: number): number {
  try {
    if (!Number.isFinite(value)) {
      logTimer('warn', 'clampJeopardyTimerDurationSec', 'non_finite', {
        input: String(value),
        clamped: JEOPARDY_TIMER_DEFAULT_SEC,
      })
      return JEOPARDY_TIMER_DEFAULT_SEC
    }
    const rounded = Math.round(value)
    const clamped = Math.min(
      JEOPARDY_TIMER_MAX_SEC,
      Math.max(JEOPARDY_TIMER_MIN_SEC, rounded),
    )
    if (clamped !== rounded) {
      logTimer('warn', 'clampJeopardyTimerDurationSec', 'clamped', {
        input: value,
        clamped,
      })
    }
    return clamped
  } catch (err) {
    logTimerFailure('clampJeopardyTimerDurationSec', err, { input: value })
    return JEOPARDY_TIMER_DEFAULT_SEC
  }
}

export function normalizeJeopardyTimerEnabled(value: unknown): boolean {
  try {
    if (typeof value === 'boolean') return value
    if (value === 'true' || value === 1) return true
    if (value === 'false' || value === 0) return false
    logTimer('warn', 'normalizeJeopardyTimerEnabled', 'unexpected_value', {
      input: String(value),
      outcome: String(JEOPARDY_TIMER_DEFAULT_ENABLED),
    })
    return JEOPARDY_TIMER_DEFAULT_ENABLED
  } catch (err) {
    logTimerFailure('normalizeJeopardyTimerEnabled', err)
    return JEOPARDY_TIMER_DEFAULT_ENABLED
  }
}

export function sessionTimerConfig(session: {
  timerEnabled?: boolean
  timerDurationSec?: number
}): { timerEnabled: boolean; timerDurationSec: number } {
  try {
    const timerEnabled =
      session.timerEnabled === undefined
        ? JEOPARDY_TIMER_DEFAULT_ENABLED
        : Boolean(session.timerEnabled)
    const rawDuration = session.timerDurationSec ?? JEOPARDY_TIMER_DEFAULT_SEC
    const timerDurationSec = clampJeopardyTimerDurationSec(rawDuration)
    if (
      session.timerDurationSec !== undefined &&
      session.timerDurationSec !== timerDurationSec
    ) {
      logTimer('warn', 'sessionTimerConfig', 'stored_duration_adjusted', {
        input: session.timerDurationSec,
        timerDurationSec,
        timerEnabled,
      })
    }
    return { timerEnabled, timerDurationSec }
  } catch (err) {
    logTimerFailure('sessionTimerConfig', err)
    return {
      timerEnabled: JEOPARDY_TIMER_DEFAULT_ENABLED,
      timerDurationSec: JEOPARDY_TIMER_DEFAULT_SEC,
    }
  }
}

export function computeRoundEndsAt(
  openedAtIso: string,
  durationSec: number,
): string {
  try {
    const opened = Date.parse(openedAtIso)
    const usedFallbackClock = !Number.isFinite(opened)
    const base = usedFallbackClock ? Date.now() : opened
    if (usedFallbackClock) {
      logTimer('warn', 'computeRoundEndsAt', 'invalid_opened_at', {
        input: openedAtIso,
        timerDurationSec: durationSec,
      })
    }
    return new Date(base + durationSec * 1000).toISOString()
  } catch (err) {
    logTimerFailure('computeRoundEndsAt', err, {
      input: openedAtIso,
      timerDurationSec: durationSec,
    })
    return new Date(Date.now() + durationSec * 1000).toISOString()
  }
}

export function isPastRoundDeadline(
  roundEndsAt: string | undefined,
  nowMs: number = Date.now(),
): boolean {
  try {
    if (!roundEndsAt?.trim()) return false
    const end = Date.parse(roundEndsAt)
    if (!Number.isFinite(end)) {
      logTimer('warn', 'isPastRoundDeadline', 'invalid_round_ends_at', {
        input: roundEndsAt,
      })
      return false
    }
    return nowMs > end
  } catch (err) {
    logTimerFailure('isPastRoundDeadline', err, { input: roundEndsAt })
    return false
  }
}

export function formatCountdownMmSs(remainingMs: number): string {
  try {
    const totalSec = Math.max(0, Math.ceil(remainingMs / 1000))
    const minutes = Math.floor(totalSec / 60)
    const seconds = totalSec % 60
    return `${minutes}:${seconds.toString().padStart(2, '0')}`
  } catch (err) {
    logTimerFailure('formatCountdownMmSs', err, { input: remainingMs })
    return '0:00'
  }
}

/** Timer configured but host has not started the countdown yet. */
export function isRoundTimerPaused(
  timerEnabled: boolean,
  durationSec: number,
  roundEndsAt: string | undefined,
): boolean {
  try {
    return timerEnabled && durationSec > 0 && !roundEndsAt?.trim()
  } catch (err) {
    logTimerFailure('isRoundTimerPaused', err, {
      timerEnabled,
      timerDurationSec: durationSec,
    })
    return false
  }
}

export function isRoundTimerRunning(
  timerEnabled: boolean,
  durationSec: number,
  roundEndsAt: string | undefined,
): boolean {
  try {
    return timerEnabled && durationSec > 0 && Boolean(roundEndsAt?.trim())
  } catch (err) {
    logTimerFailure('isRoundTimerRunning', err, {
      timerEnabled,
      timerDurationSec: durationSec,
    })
    return false
  }
}
