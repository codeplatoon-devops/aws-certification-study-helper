import {
  DescribeUserCommand,
  GetUserIdCommand,
  IdentitystoreClient,
  ResourceNotFoundException,
} from '@aws-sdk/client-identitystore'

const client = new IdentitystoreClient({})

export type DirectoryLookup = {
  username: string
  email?: string
}

/**
 * Reads the Identity Center user type for this sign-in. A missing user or
 * a directory error returns null so the token stays a student token and
 * sign-in itself still succeeds.
 */
export async function directoryUserType(lookup: DirectoryLookup): Promise<string | null> {
  const storeId = process.env.IDENTITY_STORE_ID?.trim()
  if (!storeId) return null
  try {
    const userId =
      (await userIdFor(storeId, 'userName', lookup.username)) ??
      (lookup.email?.trim()
        ? await userIdFor(storeId, 'emails.value', lookup.email.trim())
        : null)
    if (!userId) return null
    const described = await client.send(
      new DescribeUserCommand({ IdentityStoreId: storeId, UserId: userId }),
    )
    return described.UserType ?? null
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error('identitystore DescribeUser/GetUserId failed', {
      username: lookup.username,
      message,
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
