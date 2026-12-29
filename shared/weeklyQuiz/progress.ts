export type SubmittedAttempt = {
  studentSub: string
  week: number
  correct: number
  total: number
  submitted: boolean
}

export type WeeklyStudentScore = {
  studentSub: string
  correct: number
  total: number
  percent: number
  submitted: boolean
}

export function weeklyScore(correct: number, total: number): number {
  if (total <= 0) return 0
  return Math.round((correct / total) * 1000) / 10
}

/** Missed quizzes stay unscored. Class average uses submitters only. */
export function weeklyClassAverage(rows: readonly WeeklyStudentScore[]): number | null {
  const submitted = rows.filter((row) => row.submitted && row.total > 0)
  if (submitted.length === 0) return null
  const sum = submitted.reduce((acc, row) => acc + row.percent, 0)
  return Math.round((sum / submitted.length) * 10) / 10
}

export function aggregateScore(attempts: readonly SubmittedAttempt[]): {
  correct: number
  total: number
  percent: number
  quizzesTaken: number
} {
  const submitted = attempts.filter((attempt) => attempt.submitted)
  const correct = submitted.reduce((sum, attempt) => sum + attempt.correct, 0)
  const total = submitted.reduce((sum, attempt) => sum + attempt.total, 0)
  return {
    correct,
    total,
    percent: weeklyScore(correct, total),
    quizzesTaken: submitted.length,
  }
}

export function missedQuizCount(
  expectedWeeks: readonly number[],
  submittedWeeks: readonly number[],
): number {
  const taken = new Set(submittedWeeks)
  return expectedWeeks.filter((week) => !taken.has(week)).length
}
