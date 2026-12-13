import { fetchAuthSession } from 'aws-amplify/auth'
import { BANK_REVIEWER_GROUP } from '../../shared/bankReview.ts'
import { COHORT_REPORTS_GROUP } from '../../shared/cohortReport.ts'

async function currentGroups(): Promise<string[]> {
  const session = await fetchAuthSession()
  const claim = session.tokens?.accessToken?.payload['cognito:groups']
  if (Array.isArray(claim)) return claim.map(String)
  if (typeof claim === 'string') {
    return claim.split(',').map((part) => part.trim()).filter(Boolean)
  }
  return []
}

export async function currentUserIsBankReviewer(): Promise<boolean> {
  return (await currentGroups()).includes(BANK_REVIEWER_GROUP)
}

export async function currentUserIsCohortReporter(): Promise<boolean> {
  return (await currentGroups()).includes(COHORT_REPORTS_GROUP)
}
