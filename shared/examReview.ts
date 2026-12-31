/**
 * Shared labels for exam review. The number is the one the student saw
 * on the exam when it was saved. Older attempts fall back to list order.
 */

export function examQuestionNumber(
  question: { examNumber?: number | null },
  index: number,
): number {
  const saved = question.examNumber
  if (typeof saved === 'number' && Number.isInteger(saved) && saved >= 1) {
    return saved
  }
  return index + 1
}

export function examReviewHeading(input: {
  examNumber?: number | null
  index: number
  total: number
  permanentLabel?: string | null
}): string {
  const number = examQuestionNumber(
    { examNumber: input.examNumber },
    input.index,
  )
  const ofTotal =
    Number.isInteger(input.total) && input.total > 0
      ? `Question ${number} of ${input.total}`
      : `Question ${number}`
  const label = input.permanentLabel?.trim()
  return label ? `${ofTotal} · ${label}` : ofTotal
}

export function savedExamNumber(raw: unknown): number | undefined {
  return Number.isInteger(raw) && Number(raw) >= 1 ? Number(raw) : undefined
}

export function savedPermanentLabel(raw: unknown): string | undefined {
  if (raw == null) return undefined
  const label = String(raw).trim()
  return label ? label : undefined
}

/** True when any saved question is missing a usable exam number. */
export function missingSavedExamOrder(
  questions: ReadonlyArray<{ examNumber?: number | null }>,
): boolean {
  if (questions.length === 0) return false
  return questions.some(
    (question) =>
      !(
        typeof question.examNumber === 'number' &&
        Number.isInteger(question.examNumber) &&
        question.examNumber >= 1
      ),
  )
}
