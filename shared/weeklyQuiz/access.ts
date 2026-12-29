import { isBankReviewer, type BankIdentity } from '../bankReview.ts'
import { identityCenterUsername } from '../reviewerAccess.ts'
import type { CohortMemberStatus } from './types.ts'

export function weeklyQuizStudentSub(identity: BankIdentity | null | undefined): string {
  return identity?.sub?.trim() || ''
}

export function weeklyQuizUsername(identity: BankIdentity | null | undefined): string {
  return identityCenterUsername(identity?.username)
}

export function claimedUserType(identity: BankIdentity | null | undefined): string {
  return String(identity?.claims?.['custom:userType'] ?? identity?.claims?.userType ?? '')
    .trim()
    .toLowerCase()
}

export function isWeeklyQuizStaff(identity: BankIdentity | null | undefined): boolean {
  if (!isBankReviewer(identity)) return false
  if (claimedUserType(identity) === 'student') return false
  return true
}

export function studentMayTakeQuiz(status: CohortMemberStatus | null | undefined): boolean {
  return status === 'active'
}

export function stripAnswersForStudent<T extends { correctOptionId?: string; explanations?: unknown }>(
  question: T,
): Omit<T, 'correctOptionId' | 'explanations'> {
  const { correctOptionId: _key, explanations: _explanations, ...rest } = question
  return rest
}
