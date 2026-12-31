/** Foxtrot weekly curriculum quiz. Question count is fixed at 12. */

export const WEEKLY_QUIZ_QUESTION_COUNT = 12
export const WEEKLY_QUIZ_CANDIDATE_COUNT = 20
export const WEEKLY_QUIZ_MIN_READY_COUNT = 12
export const WEEKLY_QUIZ_OPTION_COUNT = 4
export const WEEKLY_QUIZ_CHUNK_CHARS = 10_000
export const WEEKLY_QUIZ_RECALL_MAX_RATIO = 0.2
/** Drafts requested per open slot. The checks drop some, so the writer is asked for more. */
export const WEEKLY_QUIZ_OVER_ASK = 2
/** Write rounds per day before the week is balanced. A short day gets one more after. */
export const WEEKLY_QUIZ_WRITE_ROUNDS = 2
/**
 * No model call starts after this. A call already in flight can take 120 seconds more,
 * which still ends the run before the Lambda is stopped at 900 seconds.
 */
export const WEEKLY_QUIZ_RUN_BUDGET_MS = 660_000
export const FOXTROT_COHORT_ID = 'foxtrot'
export const FOXTROT_COHORT_END = '2027-06-30'
export const RESULT_RETENTION_DAYS = 90
export const CURRICULUM_S3_PREFIX = 'weekly-quiz-curriculum/'
export const WEEKLY_QUIZ_MODEL_ID = 'amazon.nova-pro-v1:0'

/** Assessment, mini-capstone, and career weeks have no Foxtrot quiz. */
export const FOXTROT_QUIZ_WEEKS = [
  7, 8, 9, 11, 12, 13, 14, 16, 17, 18, 19, 21, 22, 23,
] as const

export const WEEKLY_QUIZ_WEEK_TOPICS: Record<number, string> = {
  7: 'Terraform intro',
  8: 'Remote state',
  9: 'Lex',
  11: 'GitHub Actions intro',
  12: 'Memory layering',
  13: 'LangChain',
  14: 'CI/CD pipeline',
  16: 'ML fundamentals',
  17: 'Intro to SageMaker',
  18: 'SageMaker integrations',
  19: 'Kubernetes',
  21: 'Intro to Bedrock',
  22: 'RAG',
  23: 'Bedrock agent flows',
}

export function isFoxtrotQuizWeek(week: number): boolean {
  return (FOXTROT_QUIZ_WEEKS as readonly number[]).includes(week)
}

/** Cohort end plus 90 days, as a DynamoDB TTL epoch in seconds. */
export function resultTtlEpoch(cohortEnd = FOXTROT_COHORT_END): number {
  const endMs = Date.parse(`${cohortEnd}T23:59:59.000Z`)
  return Math.floor((endMs + RESULT_RETENTION_DAYS * 86_400_000) / 1000)
}

export function weeklyQuizEnabled(raw = process.env.WEEKLY_QUIZ_ENABLED): boolean {
  if (raw == null || raw.trim() === '') return true
  return raw.trim() !== '0' && raw.trim().toLowerCase() !== 'false'
}
