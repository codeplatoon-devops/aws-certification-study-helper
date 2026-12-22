import type { BankIdentity } from '../bankReview.ts'
import { usablePersonName } from '../personName.ts'
import { jeopardyDisplayNameFromIdentity } from './displayNames.ts'

const CLAIM_KEYS = [
  'given_name',
  'custom:given_name',
  'name',
  'preferred_username',
  'custom:preferred_name',
  'email',
  'sub',
  'cognito:groups',
] as const

function claimString(
  claims: Record<string, unknown>,
  key: string,
): string {
  const value = claims[key]
  return typeof value === 'string' ? value.trim() : ''
}

/** Merge AppSync/Cognito identity fields into a single claims map. */
export function normalizeBankIdentity(
  raw: BankIdentity | null | undefined,
): BankIdentity | null | undefined {
  if (!raw || typeof raw !== 'object') return raw
  const record = raw as Record<string, unknown>
  const baseClaims =
    record.claims && typeof record.claims === 'object'
      ? { ...(record.claims as Record<string, unknown>) }
      : {}
  for (const key of CLAIM_KEYS) {
    const top = record[key]
    if (typeof top === 'string' && top.trim() && baseClaims[key] == null) {
      baseClaims[key] = top.trim()
    }
  }
  const groups = Array.isArray(record.groups)
    ? record.groups.map(String)
    : raw.groups
  return {
    sub: typeof record.sub === 'string' ? record.sub : raw.sub,
    username:
      typeof record.username === 'string' ? record.username : raw.username,
    groups: groups ?? null,
    claims: baseClaims,
  }
}

/** Prefer SAML/Cognito given_name; fall back to display name and email local-part. */
export function jeopardyNameFromClaims(
  claims: Record<string, unknown> | null | undefined,
): { givenName?: string; preferredName?: string } {
  const map = claims ?? {}
  const givenDirect =
    claimString(map, 'given_name') || claimString(map, 'custom:given_name')
  const fromName = claimString(map, 'name')
  const firstFromFullName = fromName.split(/\s+/).find((part) => part.trim()) ?? ''
  const givenName =
    usablePersonName(givenDirect) ||
    usablePersonName(firstFromFullName) ||
    undefined
  const preferred =
    claimString(map, 'preferred_username') ||
    claimString(map, 'custom:preferred_name')
  const email = claimString(map, 'email')
  const emailLocal =
    email.includes('@') && !email.startsWith('@')
      ? (email.split('@')[0] ?? '')
      : ''
  const preferredName =
    usablePersonName(preferred) || usablePersonName(emailLocal) || undefined
  return { givenName, preferredName }
}

export function jeopardyJoinDisplayName(
  identity: BankIdentity | null | undefined,
  fallbackIndex: number,
): string {
  const normalized = normalizeBankIdentity(identity)
  const parts = jeopardyNameFromClaims(normalized?.claims ?? {})
  return jeopardyDisplayNameFromIdentity({
    givenName: parts.givenName,
    preferredName: parts.preferredName,
    fallbackIndex,
  })
}