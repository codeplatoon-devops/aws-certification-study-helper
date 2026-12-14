import { BANK_REVIEWER_GROUP } from './bankReview.ts'

/**
 * Identity Center user type set when someone is added to foxtrot-students.
 * Instructor and TA see the certify screens. Student and a blank type do not.
 */
const STAFF_USER_TYPES = new Set(['instructor', 'ta', 'teaching assistant'])

export function isStaffUserType(userType: string | null | undefined): boolean {
  const value = userType?.trim().toLowerCase()
  return Boolean(value && STAFF_USER_TYPES.has(value))
}

/** Cognito stores the Identity Center username after the provider prefix. */
export function identityCenterUsername(cognitoUsername: string | null | undefined): string {
  if (!cognitoUsername) return ''
  const separator = cognitoUsername.indexOf('_')
  return (separator >= 0 ? cognitoUsername.slice(separator + 1) : cognitoUsername).trim()
}

/**
 * Groups for the access token. Null leaves Cognito's groups unchanged.
 * A staff user type that is not yet a reviewer is appended, and an existing
 * group such as cohort-reports stays on the token.
 */
export function reviewerTokenGroups(
  userType: string | null | undefined,
  currentGroups: readonly string[],
): string[] | null {
  if (!isStaffUserType(userType)) return null
  if (currentGroups.includes(BANK_REVIEWER_GROUP)) return null
  return [...currentGroups, BANK_REVIEWER_GROUP]
}
