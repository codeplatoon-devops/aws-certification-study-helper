export type TutorExplainSeed = {
  stem: string
  userAnswer: string
  correctAnswer?: string
  rubric?: string
  explanation?: string
  scope: string
  attemptId?: string
  /** Domain label or "Domain N" when the bank item was tagged. */
  domainLabel?: string
  tags?: string[]
  /** Official AWS docs URL attached to the bank item, when present. */
  sourceUrl?: string
}

const KEY = 'psb.tutorExplainSeed'

export function saveTutorExplainSeed(seed: TutorExplainSeed): void {
  sessionStorage.setItem(KEY, JSON.stringify(seed))
}

export function consumeTutorExplainSeed(): TutorExplainSeed | null {
  const raw = sessionStorage.getItem(KEY)
  if (!raw) return null
  sessionStorage.removeItem(KEY)
  try {
    return JSON.parse(raw) as TutorExplainSeed
  } catch {
    return null
  }
}

/** Prefill prompt so the Tutor starts from attempt facts, not guesses. */
export function formatExplainPrompt(seed: TutorExplainSeed): string {
  const parts = [
    `Please explain this missed practice question.`,
    `Use any official AWS excerpt or linked Source URL below, contrast my choice with the correct one, suggest one targeted practice drill, and cite the source.`,
    `Do not invent AWS facts or an answer key that is not in this message, my materials, or the linked official docs.`,
    ``,
    `Scope: ${seed.scope}`,
    `Question: ${seed.stem}`,
    `My answer: ${seed.userAnswer || '(blank)'}`,
  ]
  if (seed.correctAnswer) parts.push(`Correct answer: ${seed.correctAnswer}`)
  const meta = [
    seed.domainLabel?.trim() || null,
    seed.tags?.length ? seed.tags.join(', ') : null,
  ].filter(Boolean)
  if (meta.length) parts.push(`Domain/tags: ${meta.join('; ')}`)
  if (seed.sourceUrl?.trim()) parts.push(`Official source: ${seed.sourceUrl.trim()}`)
  if (seed.rubric) parts.push(`Rubric: ${seed.rubric}`)
  if (seed.explanation) parts.push(`Provided explanation: ${seed.explanation}`)
  parts.push(
    ``,
    `Explain why the correct approach is right, what I likely misunderstood, and one short study tip tied to a practice drill.`,
  )
  return parts.join('\n')
}
