import { clampJeopardyTimerDurationSec } from './timer.ts'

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
  return raw.replace(/\D/g, '')
}

/**
 * Commit a typed duration. Empty or non-numeric drafts restore the last valid
 * value; otherwise clamp into the allowed Jeopardy timer range.
 */
export function commitTimerDraft(raw: string, fallbackSec: number): number {
  const digits = sanitizeTimerDraft(raw)
  if (!digits) return clampJeopardyTimerDurationSec(fallbackSec)
  const parsed = Number(digits)
  if (!Number.isFinite(parsed)) return clampJeopardyTimerDurationSec(fallbackSec)
  return clampJeopardyTimerDurationSec(parsed)
}

/** Merge a queued timer patch onto the latest committed settings. */
export function mergeJeopardyTimerSettings(
  current: JeopardyTimerSettingsValue,
  patch: JeopardyTimerSettingsPatch,
): JeopardyTimerSettingsValue {
  return {
    timerEnabled: patch.timerEnabled ?? current.timerEnabled,
    timerDurationSec: clampJeopardyTimerDurationSec(
      patch.timerDurationSec ?? current.timerDurationSec,
    ),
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
  return editing ? lastCommittedSec : timerDurationSec
}
