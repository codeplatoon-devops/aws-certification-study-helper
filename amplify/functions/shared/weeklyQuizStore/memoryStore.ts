import type {
  CohortMemberRow,
  CurriculumWeekRow,
  WeeklyQuizAttemptRow,
  WeeklyQuizJobRow,
  WeeklyQuizQuestionRow,
  WeeklyQuizReleaseRow,
} from './records.ts'

export class MemoryWeeklyQuizStore {
  members = new Map<string, CohortMemberRow>()
  weeks = new Map<string, CurriculumWeekRow>()
  jobs = new Map<string, WeeklyQuizJobRow>()
  questions = new Map<string, WeeklyQuizQuestionRow>()
  releases = new Map<string, WeeklyQuizReleaseRow>()
  attempts = new Map<string, WeeklyQuizAttemptRow>()
  curriculumFiles = new Map<string, string>()

  reset(): void {
    this.members.clear()
    this.weeks.clear()
    this.jobs.clear()
    this.questions.clear()
    this.releases.clear()
    this.attempts.clear()
    this.curriculumFiles.clear()
  }
}

export const memoryWeeklyQuizStore = new MemoryWeeklyQuizStore()
