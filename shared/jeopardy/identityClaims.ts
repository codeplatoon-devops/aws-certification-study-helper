import type { BankIdentity } from '../bankReview.ts'
import { usableDisplayNameFromDirectory } from '../identityStoreDisplayName.ts'
import { friendlyHandleFromToken, usablePersonName } from '../personName.ts'
import { identityCenterUsername } from '../reviewerAccess.ts'
import { capDisplayName, jeopardyDisplayNameFromIdentity } from './displayNames.ts'

const CLAIM_KEYS = [
  'given_name',
  'custom:given_name',
  'name',
  'family_name',
  'preferred_username',
  'custom:preferred_name',
  'email',
  'sub',
  'cognito:username',
  'identities',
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
  const username =
    typeof record.username === 'string'
      ? record.username
      : typeof raw.username === 'string'
        ? raw.username
        : undefined
  if (username?.trim() && baseClaims['cognito:username'] == null) {
    baseClaims['cognito:username'] = username.trim()
  }
  return {
    sub: typeof record.sub === 'string' ? record.sub : raw.sub,
    username,
    groups: groups ?? null,
    claims: baseClaims,
  }
}

function federatedUserIdFromIdentities(raw: string): string {
  if (!raw.trim()) return ''
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return ''
    const first = parsed[0]
    if (first && typeof first === 'object' && first !== null && 'userId' in first) {
      const userId = (first as { userId?: unknown }).userId
      return typeof userId === 'string' ? userId.trim() : ''
    }
  } catch {
    return ''
  }
  return ''
}

/** Prefer SAML/Cognito given_name; fall back to display name and email local-part. */
export function jeopardyNameFromClaims(
  claims: Record<string, unknown> | null | undefined,
): { givenName?: string; preferredName?: string } {
  const map = claims ?? {}
  const givenDirect =
    claimString(map, 'given_name') || claimString(map, 'custom:given_name')
  const family = claimString(map, 'family_name')
  const fromName = claimString(map, 'name')
  const firstFromFullName = fromName.split(/\s+/).find((part) => part.trim()) ?? ''
  const cognitoUsername =
    claimString(map, 'cognito:username') || claimString(map, 'username')
  const idcHandle = identityCenterUsername(cognitoUsername)
  const fromFederatedUsername =
    friendlyHandleFromToken(idcHandle) ||
    friendlyHandleFromToken(cognitoUsername)
  const fromIdentities = friendlyHandleFromToken(
    federatedUserIdFromIdentities(claimString(map, 'identities')),
  )
  const givenName =
    usablePersonName(givenDirect) ||
    usablePersonName(firstFromFullName) ||
    usablePersonName(family) ||
    usablePersonName(fromFederatedUsername) ||
    usablePersonName(fromIdentities) ||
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
    usablePersonName(preferred) ||
    usablePersonName(emailLocal) ||
    undefined
  return { givenName, preferredName }
}

/** Identity Center UserName key (e.g. codeplatoonidc_eden → eden). */
export function identityStoreUsernameFromIdentity(
  identity: BankIdentity | null | undefined,
): string {
  const normalized = normalizeBankIdentity(identity)
  const claims = normalized?.claims ?? {}
  const cognitoUsername =
    claimString(claims, 'cognito:username') ||
    (typeof normalized?.username === 'string' ? normalized.username : '')
  return identityCenterUsername(cognitoUsername).toLowerCase()
}

export function resolveJeopardyJoinDisplayName(input: {
  identity: BankIdentity | null | undefined
  fallbackIndex: number
  profilePreferredName?: string | null
  requestedName?: string | null
  directoryDisplayName?: string | null
}): string {
  const fromProfile = usablePersonName(input.profilePreferredName)
  if (fromProfile) return capDisplayName(fromProfile)

  const trimmed = input.requestedName?.replace(/\s+/g, ' ').trim()
  if (trimmed) return capDisplayName(trimmed)

  const fromDirectory = usableDisplayNameFromDirectory(input.directoryDisplayName)
  if (fromDirectory) return capDisplayName(fromDirectory)

  const normalized = normalizeBankIdentity(input.identity)
  const parts = jeopardyNameFromClaims(normalized?.claims ?? {})
  return jeopardyDisplayNameFromIdentity({
    givenName: parts.givenName,
    preferredName: parts.preferredName,
    fallbackIndex: input.fallbackIndex,
  })
}

export function jeopardyJoinDisplayName(
  identity: BankIdentity | null | undefined,
  fallbackIndex: number,
  requestedName?: string | null,
  profilePreferredName?: string | null,
  directoryDisplayName?: string | null,
): string {
  return resolveJeopardyJoinDisplayName({
    identity,
    fallbackIndex,
    requestedName,
    profilePreferredName,
    directoryDisplayName,
  })
}