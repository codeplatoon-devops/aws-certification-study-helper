import {
  DescribeUserCommand,
  GetUserIdCommand,
  IdentitystoreClient,
  ResourceNotFoundException,
} from '@aws-sdk/client-identitystore'
import type { BankIdentity } from '../../../shared/bankReview.ts'
import { directoryDisplayNameFromUser } from '../../../shared/identityStoreDisplayName.ts'
import { identityStoreUsernameFromIdentity } from '../../../shared/jeopardy/identityClaims.ts'

const client = new IdentitystoreClient({})
const CACHE_TTL_MS = 5 * 60 * 1000
const cache = new Map<string, { name: string; expiresAt: number }>()

/** Identity Store accepts only `userName` (camelCase), not `UserName`. */
export const IDENTITY_STORE_USER_NAME_ATTRIBUTE_PATH = 'userName' as const

export function identityStoreGetUserIdByUsernameInput(
  storeId: string,
  username: string,
): ConstructorParameters<typeof GetUserIdCommand>[0] {
  return {
    IdentityStoreId: storeId,
    AlternateIdentifier: {
      UniqueAttribute: {
        AttributePath: IDENTITY_STORE_USER_NAME_ATTRIBUTE_PATH,
        AttributeValue: username.trim(),
      },
    },
  }
}

async function userIdForUsername(
  storeId: string,
  username: string,
): Promise<string | null> {
  const value = username.trim()
  if (!value) return null
  try {
    const found = await client.send(
      new GetUserIdCommand(identityStoreGetUserIdByUsernameInput(storeId, value)),
    )
    return found.UserId ?? null
  } catch (error) {
    if (error instanceof ResourceNotFoundException) return null
    throw error
  }
}

/** IAM Identity Center directory display name for a joining student; never throws. */
export async function lookupDirectoryDisplayNameForIdentity(
  identity: BankIdentity | null | undefined,
): Promise<string | null> {
  const storeId = process.env.IDENTITY_STORE_ID?.trim()
  if (!storeId) return null
  const username = identityStoreUsernameFromIdentity(identity)
  if (!username) return null

  const cached = cache.get(username)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.name || null
  }

  try {
    const userId = await userIdForUsername(storeId, username)
    if (!userId) {
      cache.set(username, { name: '', expiresAt: Date.now() + CACHE_TTL_MS })
      return null
    }
    const described = await client.send(
      new DescribeUserCommand({ IdentityStoreId: storeId, UserId: userId }),
    )
    const name = directoryDisplayNameFromUser(described)
    cache.set(username, { name, expiresAt: Date.now() + CACHE_TTL_MS })
    return name || null
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error('jeopardy directory name lookup failed', { username, message })
    return null
  }
}

/** Test hook: clear in-memory directory name cache. */
export function resetDirectoryDisplayNameCacheForTests(): void {
  cache.clear()
}