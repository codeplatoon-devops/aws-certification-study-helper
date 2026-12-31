import { clampJeopardyTimerDurationSec } from './timer.ts'
import { logTimer, logTimerFailure } from './timerLog.ts'

export type JeopardyTimerSettingsValue = {
  timerEnabled: boolean
  timerDurationSec: number
}

export type JeopardyTimerSettingsPatch = {
  timerEnabled?: boolean
  timerDurationSec?: number
}

/** Keep only digits so the host can type a duration without clamping mid-entry. */
export function sanitizeTimerDraft(raw: string): string {
  try {
    return raw.replace(/\D/g, '')
  } catch (err) {
    logTimerFailure('sanitizeTimerDraft', err, { draft: String(raw) })
    return ''
  }
}

/**
 * Commit a typed duration. Empty or non-numeric drafts restore the last valid
 * value; otherwise clamp into the allowed Jeopardy timer range.
 */
export function commitTimerDraft(raw: string, fallbackSec: number): number {
  try {
    const digits = sanitizeTimerDraft(raw)
    if (!digits) {
      const restored = clampJeopardyTimerDurationSec(fallbackSec)
      logTimer('warn', 'commitTimerDraft', 'restored_fallback', {
        draft: raw,
        fallbackSec,
        timerDurationSec: restored,
      })
      return restored
    }
    const parsed = Number(digits)
    if (!Number.isFinite(parsed)) {
      const restored = clampJeopardyTimerDurationSec(fallbackSec)
      logTimer('warn', 'commitTimerDraft', 'non_numeric', {
        draft: raw,
        fallbackSec,
        timerDurationSec: restored,
      })
      return restored
    }
    const committed = clampJeopardyTimerDurationSec(parsed)
    logTimer('info', 'commitTimerDraft', 'committed', {
      draft: raw,
      timerDurationSec: committed,
    })
    return committed
  } catch (err) {
    logTimerFailure('commitTimerDraft', err, { draft: raw, fallbackSec })
    return clampJeopardyTimerDurationSec(fallbackSec)
  }
}

/** Merge a queued timer patch onto the latest committed settings. */
export function mergeJeopardyTimerSettings(
  current: JeopardyTimerSettingsValue,
  patch: JeopardyTimerSettingsPatch,
): JeopardyTimerSettingsValue {
  try {
    const next = {
      timerEnabled: patch.timerEnabled ?? current.timerEnabled,
      timerDurationSec: clampJeopardyTimerDurationSec(
        patch.timerDurationSec ?? current.timerDurationSec,
      ),
    }
    logTimer('info', 'mergeJeopardyTimerSettings', 'merged', {
      timerEnabled: next.timerEnabled,
      timerDurationSec: next.timerDurationSec,
    })
    return next
  } catch (err) {
    logTimerFailure('mergeJeopardyTimerSettings', err, {
      timerEnabled: current.timerEnabled,
      timerDurationSec: current.timerDurationSec,
    })
    return current
  }
}

/**
 * Keep the last-saved duration in sync with the parent value unless the host
 * is still typing. After a failed save the parent restores the previous
 * duration, and the next retry must be allowed to persist.
 */
export function resyncLastCommittedTimerDuration(
  editing: boolean,
  lastCommittedSec: number,
  timerDurationSec: number,
): number {
  try {
    const next = editing ? lastCommittedSec : timerDurationSec
    if (!editing && lastCommittedSec !== timerDurationSec) {
      logTimer('info', 'resyncLastCommittedTimerDuration', 'resynced', {
        input: lastCommittedSec,
        timerDurationSec,
      })
    }
    return next
  } catch (err) {
    logTimerFailure('resyncLastCommittedTimerDuration', err, {
      timerDurationSec,
    })
    return timerDurationSec
  }
}
