import { dataClient } from '@/lib/amplifyData'
import { scrubRoute, scrubSecrets } from './scrub'

const MAX_STACK = 4000
const MAX_MESSAGE = 500

export type ReportErrorInput = {
  message: string
  stack?: string
  route?: string
  componentHint?: string
}

const PENDING_KEY = 'aws-cert-pending-errors'
const MAX_PENDING = 10

export type StoredError = {
  message: string
  stack?: string
  route?: string
  componentHint?: string
  userAgent?: string
  createdAt: string
}

function scrubMessage(message: string): string {
  return scrubSecrets(message, MAX_MESSAGE)
}

function currentRoute(explicit?: string): string | undefined {
  const raw =
    explicit ??
    (typeof window !== 'undefined'
      ? `${window.location.pathname}${window.location.search}${window.location.hash}`
      : '')
  const route = scrubRoute(raw, 300)
  return route || undefined
}

function readPending(): StoredError[] {
  if (typeof sessionStorage === 'undefined') return []
  try {
    const parsed = JSON.parse(sessionStorage.getItem(PENDING_KEY) || '[]') as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is StoredError =>
        !!item &&
        typeof item === 'object' &&
        typeof (item as StoredError).message === 'string',
    )
  } catch {
    return []
  }
}

function writePending(items: StoredError[]) {
  if (typeof sessionStorage === 'undefined') return
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(items.slice(-MAX_PENDING)))
}

function enqueue(item: StoredError) {
  const pending = readPending()
  pending.push(item)
  writePending(pending)
}

/** Record a caught student-flow failure. Fire-and-forget. */
export function reportCaught(componentHint: string, err: unknown): void {
  const message =
    err instanceof Error ? err.message : String(err || 'Unknown error')
  reportError({
    message,
    stack: err instanceof Error ? err.stack : undefined,
    componentHint,
  })
}

/** Persist a runtime error. Fire-and-forget; never throws into the UI. */
export function reportError(input: ReportErrorInput): void {
  const message = scrubMessage(String(input.message || 'Unknown error'))
  if (!message) return
  const record: StoredError = {
    message,
    stack: input.stack ? scrubSecrets(input.stack, MAX_STACK) : undefined,
    route: currentRoute(input.route),
    componentHint: input.componentHint?.slice(0, 120),
    userAgent:
      typeof navigator !== 'undefined'
        ? navigator.userAgent.slice(0, 200)
        : undefined,
    createdAt: new Date().toISOString(),
  }

  void (async () => {
    try {
      const { errors } = await dataClient.models.ErrorLog.create(record)
      if (errors?.length) enqueue(record)
    } catch {
      enqueue(record)
    }
  })()
}

/**
 * Upload errors captured before sign-in. Owner isolation means they stay
 * in this tab until a signed-in session can write them.
 */
export function flushPendingErrors(): void {
  const pending = readPending()
  if (pending.length === 0) return
  writePending([])
  void (async () => {
    const failed: StoredError[] = []
    for (const item of pending) {
      try {
        const { errors } = await dataClient.models.ErrorLog.create(item)
        if (errors?.length) failed.push(item)
      } catch {
        failed.push(item)
      }
    }
    if (failed.length === 0) return
    const latest = readPending()
    writePending([...failed, ...latest])
  })()
}

let globalHandlersInstalled = false

/** Install once: window.onerror + unhandledrejection. */
export function installGlobalErrorHandlers(): void {
  if (globalHandlersInstalled || typeof window === 'undefined') return
  globalHandlersInstalled = true

  window.addEventListener('error', (event) => {
    reportError({
      message: event.message || String(event.error ?? 'window.error'),
      stack: event.error instanceof Error ? event.error.stack : undefined,
      componentHint: 'window.onerror',
    })
  })

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason
    const message =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : 'Unhandled promise rejection'
    reportError({
      message,
      stack: reason instanceof Error ? reason.stack : undefined,
      componentHint: 'unhandledrejection',
    })
  })
}
