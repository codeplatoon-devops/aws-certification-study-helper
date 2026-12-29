import {
  DescribeUserCommand,
  GetUserIdCommand,
  IdentitystoreClient,
  ResourceNotFoundException,
} from '@aws-sdk/client-identitystore'
import type { BankIdentity } from '../../../shared/bankReview.ts'
import { identityCenterUsername, isStaffUserType } from '../../../shared/reviewerAccess.ts'
import {
  claimedUserType,
  isWeeklyQuizStaff,
  weeklyQuizUsername,
} from '../../../shared/weeklyQuiz/access.ts'

const client = new IdentitystoreClient({})
const CACHE_TTL_MS = 5 * 60 * 1000
const cache = new Map<string, { userType: string | null; expiresAt: number }>()

export async function weeklyQuizStaffAllowed(
  identity: BankIdentity | null | undefined,
): Promise<boolean> {
  if (!isWeeklyQuizStaff(identity)) return false
  if (process.env.WEEKLY_QUIZ_STORE === 'memory' || process.env.WEEKLY_QUIZ_DIRECTORY === 'skip') {
    return claimedUserType(identity) !== 'student'
  }
  const userType = await directoryUserType(identity)
  return isStaffUserType(userType)
}

async function directoryUserType(identity: BankIdentity | null | undefined): Promise<string | null> {
  const storeId = process.env.IDENTITY_STORE_ID?.trim()
  if (!storeId) return null
  const username = weeklyQuizUsername(identity) || identityCenterUsername(identity?.username)
  const email = String(identity?.claims?.email ?? '').trim()
  const cacheKey = `${storeId}:${username}:${email}`
  const cached = cache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) return cached.userType
  const userType = await lookupUserType(storeId, username, email)
  cache.set(cacheKey, { userType, expiresAt: Date.now() + CACHE_TTL_MS })
  return userType
}

async function lookupUserType(
  storeId: string,
  username: string,
  email: string,
): Promise<string | null> {
  try {
    const userId =
      (await userIdFor(storeId, 'userName', username)) ??
      (email ? await userIdFor(storeId, 'emails.value', email) : null)
    if (!userId) return null
    const described = await client.send(
      new DescribeUserCommand({ IdentityStoreId: storeId, UserId: userId }),
    )
    return described.UserType ?? null
  } catch (error) {
    console.error('weekly quiz directory lookup failed', {
      username,
      message: error instanceof Error ? error.message : String(error),
    })
    return null
  }
}

async function userIdFor(
  storeId: string,
  attributePath: string,
  attributeValue: string,
): Promise<string | null> {
  const value = attributeValue.trim()
  if (!value) return null
  try {
    const found = await client.send(
      new GetUserIdCommand({
        IdentityStoreId: storeId,
        AlternateIdentifier: {
          UniqueAttribute: { AttributePath: attributePath, AttributeValue: value },
        },
      }),
    )
    return found.UserId ?? null
  } catch (error) {
    if (error instanceof ResourceNotFoundException) return null
    throw error
  }
}
