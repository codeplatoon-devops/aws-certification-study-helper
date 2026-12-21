import type { BankIdentity } from '../../../shared/bankReview.ts'
import { isSessionHost, playerSub } from '../../../shared/jeopardy/auth.ts'
import { JeopardyError } from '../../../shared/jeopardy/errors.ts'

export type AppSyncEvent = {
  fieldName?: string
  info?: { fieldName?: string }
  arguments?: Record<string, unknown>
  identity?: BankIdentity | null
}

export function fieldName(event: AppSyncEvent): string {
  return event.info?.fieldName ?? event.fieldName ?? ''
}

export function requireSub(identity: BankIdentity | null | undefined): string {
  const sub = playerSub(identity)
  if (!sub) throw new Error('Sign in required')
  return sub
}

export function requireString(args: Record<string, unknown>, key: string): string {
  const value = args[key]
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${key} is required`)
  }
  return value.trim()
}

export function requireInt(args: Record<string, unknown>, key: string): number {
  const value = args[key]
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(n)) throw new Error(`${key} must be an integer`)
  return n
}

export function optionalInt(args: Record<string, unknown>, key: string): number | undefined {
  if (args[key] == null) return undefined
  return requireInt(args, key)
}

export function claimGivenName(identity: BankIdentity | null | undefined): string {
  const claims = identity?.claims ?? {}
  const given =
    (typeof claims.given_name === 'string' && claims.given_name) ||
    (typeof claims['custom:given_name'] === 'string' &&
      claims['custom:given_name']) ||
    ''
  return given.trim()
}

export function assertSessionExists(session: unknown): asserts session is {
  status: string
} {
  if (!session) throw new JeopardyError('SESSION_NOT_FOUND')
}

/** Active gameplay (excludes missing session and finished games). */
export function assertSessionFound(session: { status: string } | null): void {
  if (!session) throw new JeopardyError('SESSION_NOT_FOUND')
  if (session.status === 'finished') throw new JeopardyError('SESSION_FINISHED')
}

export function assertOnRoster(participant: unknown): void {
  if (!participant) throw new JeopardyError('NOT_ON_ROSTER')
}

export function requireJeopardyHost(
  identity: BankIdentity | null | undefined,
  session: { hostSub: string; coHostSubsJson?: string },
  coHosts: string[],
): string {
  const sub = requireSub(identity)
  if (!isSessionHost(identity, session.hostSub, coHosts)) {
    throw new JeopardyError('FORBIDDEN')
  }
  return sub
}