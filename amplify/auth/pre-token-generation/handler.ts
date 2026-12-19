import {
  AdminAddUserToGroupCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider'
import { BANK_REVIEWER_GROUP } from '../../../shared/bankReview.ts'
import { COHORT_REPORTS_GROUP } from '../../../shared/cohortReport.ts'
import {
  identityCenterUsername,
  isStaffUserType,
  reviewerTokenGroups,
  studentHoldsStaffGroup,
} from '../../../shared/reviewerAccess.ts'
import { emitMetric } from '../../functions/shared/metrics.ts'
import { directoryUserType, type DirectoryLookup } from './directoryUserType.ts'

const cognito = new CognitoIdentityProviderClient({})

type PreTokenEvent = {
  userName?: string
  userPoolId?: string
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

export type MetricFn = (name: string, value: number) => void

const emitPreTokenMetric: MetricFn = (name, value) =>
  emitMetric('pre-token-generation', name, value)

/**
 * Applies Instructor/TA → bank-reviewers. Tests call this with a fake
 * lookup. Cognito only ever calls `handler(event, context)`.
 */
export async function applyReviewerGroups(
  event: PreTokenEvent,
  lookup: DirectoryLookupFn,
  metric: MetricFn = emitPreTokenMetric,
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
    metric('DirectoryLookupFailed', 1)
    console.error('pre-token directory lookup failed', {
      username: identityCenterUsername(event.userName),
      message,
    })
    userType = null
  }
  const groups = reviewerTokenGroups(userType, current)
  if (studentHoldsStaffGroup(userType, current)) {
    metric('StaffGroupOnStudent', 1)
  }
  console.info('pre-token reviewer lookup', {
    username: identityCenterUsername(event.userName),
    userType,
    currentGroups: current,
    nextGroups: groups,
  })
  // Persist Cognito membership so Validate bank and Cohort reports survive
  // token refresh even when federated groupOverrideDetails is ignored for the
  // access token.
  if (isStaffUserType(userType) && event.userPoolId && event.userName) {
    for (const groupName of [BANK_REVIEWER_GROUP, COHORT_REPORTS_GROUP]) {
      try {
        await cognito.send(
          new AdminAddUserToGroupCommand({
            UserPoolId: event.userPoolId,
            Username: event.userName,
            GroupName: groupName,
          }),
        )
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        metric('StaffGroupAddFailed', 1)
        console.error('admin-add staff group failed', {
          username: event.userName,
          groupName,
          message,
        })
      }
    }
  }
  if (!groups) return event
  // V2_0 reads claimsAndScopeOverrideDetails. Keep claimsOverrideDetails for
  // older trigger configs.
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
