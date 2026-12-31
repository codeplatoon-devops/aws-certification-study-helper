export type WeeklyQuizQuestionStatus = 'draft' | 'approved' | 'rejected' | 'voided'

export type WeeklyQuizOption = {
  id: string
  text: string
}

export type WeeklyQuizQuestion = {
  id: string
  prompt: string
  options: WeeklyQuizOption[]
  correctOptionId: string
  explanations: Record<string, string>
  sourceFile: string
  /** A passage found word for word in sourceFile when the draft was generated. */
  sourceQuote?: string
  sourceCommit: string
  day: string
  topic: string
  status: WeeklyQuizQuestionStatus
  flags: string[]
}

export type WeeklyQuizReleaseStatus = 'open' | 'closed'

export type FrozenQuizQuestion = {
  id: string
  prompt: string
  options: WeeklyQuizOption[]
  correctOptionId: string
  explanations: Record<string, string>
  sourceFile: string
  sourceQuote?: string
  day: string
  topic: string
}

export type WeeklyQuizJobStatus = 'queued' | 'running' | 'ready' | 'failed'

export type WeeklyQuizDayStatus = {
  day: string
  status: WeeklyQuizJobStatus
  error?: string
  /** Drafts dropped during generation, counted by reason. */
  dropped?: Record<string, number>
  /** Extracted objectives left out because their evidence was not in the lesson. */
  skippedObjectives?: number
}

export type CohortMemberStatus = 'active' | 'withdrawn'
