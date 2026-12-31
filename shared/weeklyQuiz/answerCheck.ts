/**
 * Blind answer check. The model solves each draft without seeing the marked
 * answer; code then compares. Anything unclear counts against the draft.
 */
import type { WeeklyQuizOption } from './types.ts'

export type CheckableQuestion = {
  prompt: string
  options: readonly WeeklyQuizOption[]
  correctOptionId: string
}

export type BlindQuestion = {
  id: string
  prompt: string
  options: Array<{ label: string; text: string }>
}

export type AnswerVerdict = { ok: true } | { ok: false; reason: string }

const LABELS = ['A', 'B', 'C', 'D']

/** The reply could be read more than one way, so the draft is not kept. */
const UNCLEAR = 'answer check reply was unclear'

/** Options in the order the checker sees them. The start moves by one per question. */
function shownOptions(question: CheckableQuestion, index: number): WeeklyQuizOption[] {
  const shift = (index + 1) % question.options.length
  return [...question.options.slice(shift), ...question.options.slice(0, shift)]
}

/** Drafts as the checker sees them: no marked answer, no explanations, lettered options. */
export function blindQuestions(questions: readonly CheckableQuestion[]): BlindQuestion[] {
  return questions.map((question, index) => ({
    id: `q${index + 1}`,
    prompt: question.prompt,
    options: shownOptions(question, index).map((option, position) => ({
      label: LABELS[position],
      text: option.text,
    })),
  }))
}

/** One verdict per draft, in order, from the checker's parsed reply. */
export function answerVerdicts(
  questions: readonly CheckableQuestion[],
  reply: unknown,
): AnswerVerdict[] {
  const rows = Array.isArray(reply)
    ? reply
    : ((reply as { results?: unknown } | null)?.results ?? [])
  const results = (Array.isArray(rows) ? rows : []) as Array<Record<string, unknown> | null>
  return questions.map((question, index) => {
    const matches = results.filter((row) => String(row?.id ?? '').trim() === `q${index + 1}`)
    const result = matches[0]
    if (!result) return { ok: false, reason: 'answer check returned no result' }
    if (matches.length > 1) return { ok: false, reason: UNCLEAR }
    const shown = shownOptions(question, index)
    const optionId = (label: unknown) =>
      shown[LABELS.indexOf(String(label ?? '').trim().toUpperCase())]?.id
    const answer = optionId(result.answer)
    if (!answer) return { ok: false, reason: 'answer check found no answer' }
    if (answer !== question.correctOptionId) return { ok: false, reason: 'answer check disagrees' }
    // Left out means none. Anything else must be a list of option letters.
    const also = result.alsoCorrect ?? []
    if (!Array.isArray(also)) return { ok: false, reason: UNCLEAR }
    const alsoIds = also.map(optionId)
    if (alsoIds.some((id) => !id)) return { ok: false, reason: UNCLEAR }
    if (alsoIds.some((id) => id !== answer)) {
      return { ok: false, reason: 'answer check found more than one answer' }
    }
    return { ok: true }
  })
}
