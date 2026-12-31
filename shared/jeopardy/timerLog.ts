export const TIMER_LOG_PREFIX = '[jeopardy-timer]'

export type TimerLogLevel = 'info' | 'warn' | 'error'

export type TimerLogFields = {
  sessionId?: string
  roundNumber?: number
  timerEnabled?: boolean
  timerDurationSec?: number
  draft?: string
  expectedStateVersion?: number
  attempt?: number
  outcome?: string
  message?: string
  input?: number | string
  clamped?: number
  fallbackSec?: number
  [key: string]: string | number | boolean | undefined
}

export type TimerLogRecord = {
  level: TimerLogLevel
  fn: string
  event: string
  fields?: TimerLogFields
}

type TimerLogSink = (record: TimerLogRecord) => void

function defaultSink(record: TimerLogRecord): void {
  const payload = {
    fn: record.fn,
    event: record.event,
    ...record.fields,
  }
  if (record.level === 'error') {
    console.error(TIMER_LOG_PREFIX, payload)
    return
  }
  if (record.level === 'warn') {
    console.warn(TIMER_LOG_PREFIX, payload)
    return
  }
  console.info(TIMER_LOG_PREFIX, payload)
}

let sink: TimerLogSink = defaultSink

/** Test hook. Pass null to restore the console sink. */
export function setTimerLogSink(next: TimerLogSink | null): void {
  sink = next ?? defaultSink
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err || 'Unknown timer error')
}

/** Runtime timer log. Never throws into gameplay. */
export function logTimer(
  level: TimerLogLevel,
  fn: string,
  event: string,
  fields?: TimerLogFields,
): void {
  try {
    sink({ level, fn, event, fields })
  } catch {
    // Logging must not break the classroom timer.
  }
}

export function logTimerFailure(
  fn: string,
  err: unknown,
  fields?: TimerLogFields,
): void {
  logTimer('error', fn, 'failed', {
    ...fields,
    message: errorMessage(err),
  })
}
