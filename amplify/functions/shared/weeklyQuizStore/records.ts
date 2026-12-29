import type {
  CohortMemberStatus,
  FrozenQuizQuestion,
  WeeklyQuizDayStatus,
  WeeklyQuizJobStatus,
  WeeklyQuizQuestion,
  WeeklyQuizReleaseStatus,
} from '../../../../shared/weeklyQuiz/types.ts'

export type CohortMemberRow = {
  id: string
  cohortId: string
  username: string
  studentSub?: string
  status: CohortMemberStatus
  ttl: number
}

export type CurriculumWeekRow = {
  id: string
  cohortId: string
  week: number
  sourceCommit: string
  filesJson: string
  skippedJson: string
  updatedAt: string
}

export type WeeklyQuizJobRow = {
  id: string
  cohortId: string
  week: number
  status: WeeklyQuizJobStatus
  daysJson: string
  tokenUse: number
  error?: string
  createdAt: string
  updatedAt: string
}

export type WeeklyQuizQuestionRow = WeeklyQuizQuestion & {
  cohortId: string
  week: number
  jobId: string
  reviewerSub?: string
  createdAt: string
  updatedAt: string
}

export type WeeklyQuizReleaseRow = {
  id: string
  cohortId: string
  week: number
  status: WeeklyQuizReleaseStatus
  frozenJson: string
  voidedIdsJson: string
  releasedAt: string
  closedAt?: string
}

export type WeeklyQuizAttemptRow = {
  id: string
  cohortId: string
  releaseId: string
  week: number
  studentSub: string
  orderJson: string
  answersJson: string
  correct: number
  total: number
  submitted: boolean
  submittedAt?: string
  ttl: number
  updatedAt: string
}

export function parseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function frozenQuestions(row: WeeklyQuizReleaseRow): FrozenQuizQuestion[] {
  return parseJson<FrozenQuizQuestion[]>(row.frozenJson, [])
}

export function dayStatuses(row: WeeklyQuizJobRow): WeeklyQuizDayStatus[] {
  return parseJson<WeeklyQuizDayStatus[]>(row.daysJson, [])
}
