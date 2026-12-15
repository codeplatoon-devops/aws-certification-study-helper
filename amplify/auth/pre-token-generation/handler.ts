import { identityCenterUsername, reviewerTokenGroups } from '../../../shared/reviewerAccess.ts'
import { directoryUserType, type DirectoryLookup } from './directoryUserType.ts'

type PreTokenEvent = {
  userName?: string
  request: {
    userAttributes?: Record<string, string | undefined>
    groupConfiguration?: {
      groupsToOverride?: string[]
    }
  }
  response: {
    claimsOverrideDetails?: {
      groupOverrideDetails: {
        groupsToOverride: string[]
      }
    }
    claimsAndScopeOverrideDetails?: {
      idTokenGeneration: {
        groupOverrideDetails: { groupsToOverride: string[] }
      }
      accessTokenGeneration: {
        groupOverrideDetails: { groupsToOverride: string[] }
      }
    }
  }
}

export type DirectoryLookupFn = (
  input: DirectoryLookup,
) => Promise<string | null>

/**
 * Applies Instructor/TA → bank-reviewers. Tests call this with a fake
 * lookup. Cognito only ever calls `handler(event, context)`.
 */
export async function applyReviewerGroups(
  event: PreTokenEvent,
  lookup: DirectoryLookupFn,
): Promise<PreTokenEvent> {
  const email = event.request.userAttributes?.email
  const current = event.request.groupConfiguration?.groupsToOverride ?? []
  let userType: string | null = null
  try {
    userType = await lookup({
      username: identityCenterUsername(event.userName),
      email,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error('pre-token directory lookup failed', {
      username: identityCenterUsername(event.userName),
      message,
    })
    userType = null
  }
  const groups = reviewerTokenGroups(userType, current)
  if (!groups) return event
  event.response = {
    claimsOverrideDetails: { groupOverrideDetails: { groupsToOverride: [...groups] } },
    claimsAndScopeOverrideDetails: {
      idTokenGeneration: {
        groupOverrideDetails: { groupsToOverride: [...groups] },
      },
      accessTokenGeneration: {
        groupOverrideDetails: { groupsToOverride: [...groups] },
      },
    },
  }
  return event
}

/**
 * Cognito calls this on sign-in. Version 2 writes the group into the
 * access token, which is what the app and AppSync read. Version 1 is
 * filled too so an older trigger config still updates the ID token.
 * The directory user type Instructor or TA is what opens the staff screens.
 *
 * Second argument is the Lambda context — never treat it as a lookup.
 */
export const handler = async (event: PreTokenEvent): Promise<PreTokenEvent> => {
  return applyReviewerGroups(event, directoryUserType)
}
