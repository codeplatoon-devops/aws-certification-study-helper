import { BANK_REVIEWER_GROUP } from './bankReview.ts'
import { COHORT_REPORTS_GROUP } from './cohortReport.ts'

/**
 * Identity Center user type set when someone is added to foxtrot-students.
 * Instructor and TA see the certify screens and cohort reports. Student and a blank type do not.
 */
const STAFF_USER_TYPES = new Set(['instructor', 'ta', 'teaching assistant'])

export function isStaffUserType(userType: string | null | undefined): boolean {
  const value = userType?.trim().toLowerCase()
  return Boolean(value && STAFF_USER_TYPES.has(value))
}

/**
 * True when the directory says Student but Cognito still holds a staff group.
 * Group membership is never revoked on a user type change, so this is the
 * case to alarm on.
 */
export function studentHoldsStaffGroup(
  userType: string | null | undefined,
  currentGroups: readonly string[],
): boolean {
  if (userType?.trim().toLowerCase() !== 'student') return false
  return currentGroups.some((g) => g === BANK_REVIEWER_GROUP || g === COHORT_REPORTS_GROUP)
}

/** Cognito stores the Identity Center username after the provider prefix. */
export function identityCenterUsername(cognitoUsername: string | null | undefined): string {
  if (!cognitoUsername) return ''
  const separator = cognitoUsername.indexOf('_')
  return (separator >= 0 ? cognitoUsername.slice(separator + 1) : cognitoUsername).trim()
}

/**
 * Groups for the access token. Null leaves Cognito's groups unchanged.
 * Staff (Instructor / TA) always receive both bank-reviewers and cohort-reports
 * if either is missing, so they can open Validate bank and Cohort reports.
 */
export function reviewerTokenGroups(
  userType: string | null | undefined,
  currentGroups: readonly string[],
): string[] | null {
  if (!isStaffUserType(userType)) return null
  const needed = [BANK_REVIEWER_GROUP, COHORT_REPORTS_GROUP]
  const missing = needed.filter((g) => !currentGroups.includes(g))
  if (missing.length === 0) return null
  return [...new Set([...currentGroups, ...needed])]
}
