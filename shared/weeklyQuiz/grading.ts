import type { FrozenQuizQuestion, WeeklyQuizOption } from './types.ts'

/** Grade by option id so punctuation-only differences stay distinct. */
export function gradeByOptionId(
  selectedOptionId: string | null | undefined,
  question: Pick<FrozenQuizQuestion, 'correctOptionId'>,
): boolean {
  const selected = (selectedOptionId ?? '').trim()
  if (!selected) return false
  return selected === question.correctOptionId
}

export function optionById(
  options: readonly WeeklyQuizOption[],
  optionId: string | null | undefined,
): WeeklyQuizOption | undefined {
  const id = (optionId ?? '').trim()
  if (!id) return undefined
  return options.find((option) => option.id === id)
}

export function scoreReleasedQuiz(
  questions: readonly FrozenQuizQuestion[],
  answers: Record<string, string | undefined>,
  voidedIds: ReadonlySet<string> = new Set(),
): { correct: number; total: number; percent: number } {
  const scored = questions.filter((question) => !voidedIds.has(question.id))
  const total = scored.length
  let correct = 0
  for (const question of scored) {
    if (gradeByOptionId(answers[question.id], question)) correct += 1
  }
  const percent = total > 0 ? Math.round((correct / total) * 1000) / 10 : 0
  return { correct, total, percent }
}
