import { useEffect, useRef, useState } from 'react'
import {
  formatCountdownMmSs,
  isPastRoundDeadline,
} from '../../../shared/jeopardy/timer.ts'
import { cn } from '@/lib/utils'

export function JeopardyRoundTimer({
  roundEndsAt,
  durationSec = 60,
  projectorMode,
  onExpired,
}: {
  roundEndsAt: string
  durationSec?: number
  projectorMode?: boolean
  /** Fires once when deadline passes (host auto-lock). */
  onExpired?: () => void
}) {
  const [now, setNow] = useState(() => Date.now())
  const end = Date.parse(roundEndsAt)
  const remaining = Number.isFinite(end) ? end - now : 0
  const expired = isPastRoundDeadline(roundEndsAt, now)

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [])

  const expiredFired = useRef(false)
  useEffect(() => {
    expiredFired.current = false
  }, [roundEndsAt])
  useEffect(() => {
    if (!expired || !onExpired || expiredFired.current) return
    expiredFired.current = true
    onExpired()
  }, [expired, onExpired])

  const totalMs = Math.max(1, durationSec * 1000)
  const progress = expired ? 0 : Math.min(1, Math.max(0, remaining / totalMs))
  const urgent = !expired && remaining <= 10_000

  return (
    <div className={cn('space-y-1', projectorMode && 'scale-105')}>
      <div className="flex items-center justify-between gap-3">
        <span className="text-muted-foreground text-sm font-medium">Time remaining</span>
        <span
          className={cn(
            'font-mono text-2xl font-bold tabular-nums',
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
            urgent ? 'bg-amber-500' : 'bg-primary',
            expired && 'bg-destructive',
          )}
          style={{ width: `${progress * 100}%` }}
        />
      </div>
    </div>
  )
}