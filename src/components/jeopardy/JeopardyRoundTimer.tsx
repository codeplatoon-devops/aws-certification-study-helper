import { useEffect, useRef, useState } from 'react'
import {
  formatCountdownMmSs,
  isPastRoundDeadline,
  isRoundTimerPaused,
} from '../../../shared/jeopardy/timer.ts'
import { logTimer, logTimerFailure } from '../../../shared/jeopardy/timerLog.ts'
import { cn } from '@/lib/utils'

export function JeopardyRoundTimer({
  roundEndsAt,
  durationSec = 60,
  timerEnabled = true,
  projectorMode,
  onExpired,
}: {
  roundEndsAt?: string
  durationSec?: number
  timerEnabled?: boolean
  projectorMode?: boolean
  /** Fires once when deadline passes (host auto-lock). */
  onExpired?: () => void
}) {
  const [now, setNow] = useState(() => Date.now())
  const paused = isRoundTimerPaused(timerEnabled, durationSec, roundEndsAt)
  const end = roundEndsAt ? Date.parse(roundEndsAt) : NaN
  const totalMs = Math.max(1, durationSec * 1000)
  const rawRemaining = Number.isFinite(end) ? end - now : totalMs
  const remaining = paused
    ? totalMs
    : Math.min(totalMs, Math.max(0, rawRemaining))
  const expired =
    !paused && timerEnabled && durationSec > 0 && isPastRoundDeadline(roundEndsAt, now)

  useEffect(() => {
    if (roundEndsAt) setNow(Date.now())
  }, [roundEndsAt])

  useEffect(() => {
    if (paused) return
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [paused, roundEndsAt])

  const expiredFired = useRef(false)
  useEffect(() => {
    expiredFired.current = false
  }, [roundEndsAt])
  useEffect(() => {
    if (!expired || !onExpired || expiredFired.current) return
    expiredFired.current = true
    try {
      logTimer('info', 'JeopardyRoundTimer.onExpired', 'deadline_reached', {
        timerDurationSec: durationSec,
        input: roundEndsAt,
      })
      onExpired()
    } catch (err) {
      logTimerFailure('JeopardyRoundTimer.onExpired', err, {
        timerDurationSec: durationSec,
        input: roundEndsAt,
      })
    }
  }, [expired, onExpired, durationSec, roundEndsAt])

  const progress = paused ? 1 : expired ? 0 : Math.min(1, Math.max(0, remaining / totalMs))
  const urgent = !paused && !expired && remaining <= 10_000

  return (
    <div className={cn('space-y-1', projectorMode && 'scale-105')}>
      <div className="flex items-center justify-between gap-3">
        <span className="text-muted-foreground text-sm font-medium">
          {paused ? 'Timer ready' : 'Time remaining'}
        </span>
        <span
          className={cn(
            'font-mono text-2xl font-bold tabular-nums',
            paused && 'text-sky-600 dark:text-sky-400',
            urgent && 'text-amber-600 dark:text-amber-400',
            expired && 'text-destructive',
          )}
        >
          {expired ? '0:00' : formatCountdownMmSs(remaining)}
        </span>
      </div>
      <div className="bg-muted h-2.5 overflow-hidden rounded-full">
        <div
          className={cn(
            'h-full rounded-full transition-all duration-300',
            paused && 'bg-sky-500',
            urgent ? 'bg-amber-500' : !paused && 'bg-primary',
            expired && 'bg-destructive',
          )}
          style={{ width: `${progress * 100}%` }}
        />
      </div>
      {paused ? (
        <p className="text-muted-foreground text-xs">Host will start the clock when ready.</p>
      ) : null}
    </div>
  )
}