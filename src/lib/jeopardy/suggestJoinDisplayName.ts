import type { BankIdentity } from '../../../shared/bankReview.ts'
import { jeopardyJoinDisplayName } from '../../../shared/jeopardy/identityClaims.ts'

/** Suggest a scoreboard name from the signed-in user before they join a lobby. */
export function suggestJeopardyJoinDisplayName(input: {
  userId: string
  username?: string | null
  email?: string | null
  givenName?: string | null
  identitiesJson?: string | null
}): string {
  const identity: BankIdentity = {
    sub: input.userId,
    username: input.username ?? undefined,
    claims: {
      email: input.email ?? undefined,
      given_name: input.givenName ?? undefined,
      'cognito:username': input.username ?? undefined,
      identities: input.identitiesJson ?? undefined,
    },
  }
  return jeopardyJoinDisplayName(identity, 1)
}