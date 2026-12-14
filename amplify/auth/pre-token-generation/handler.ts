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

/**
 * Cognito calls this on sign-in. Version 2 writes the group into the
 * access token, which is what the app and AppSync read. Version 1 is
 * filled too so an older trigger config still updates the ID token.
 * The directory user type Instructor or TA is what opens the staff screens.
 */
export const handler = async (
  event: PreTokenEvent,
  lookup: (input: DirectoryLookup) => Promise<string | null> = directoryUserType,
): Promise<PreTokenEvent> => {
  const email = event.request.userAttributes?.email
  const current = event.request.groupConfiguration?.groupsToOverride ?? []
  let userType: string | null = null
  try {
    userType = await lookup({
      username: identityCenterUsername(event.userName),
      email,
    })
  } catch {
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
