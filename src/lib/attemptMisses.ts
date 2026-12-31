/**
 * Structured practice-miss facts for Tutor personalization and Explain hand-offs.
 * Reads owner-private attempt payloads only — never invents keys or sources.
 *
 * Uses relative imports and a local payload reader so unit tests can run under
 * node --test without the Vite `@/` alias or Amplify client modules.
 */
import type {
  Attempt,
  AttemptGrade,
  AttemptPayload,
  AttemptQuestion,
} from './attempts.ts'
import {
  correctOptionText,
  formatSelectedOptions,
  isObjectiveCorrect,
  isObjectiveType,
} from '../../shared/grading.ts'
import { sourceUrlsFromNotes } from '../../shared/docSnapshots.ts'
import { isAllowedOfficialDocUrl } from '../../shared/officialDocUrl.ts'

/** Written scores below this count as a miss (matches Attempt Detail). */
export const WRITTEN_MISS_THRESHOLD = 70

export const MAX_MISSES_IN_SUMMARY = 3

export type AttemptMiss = {
  stem: string
  userAnswer: string
  correctAnswer: string
  domainLabel?: string
  tags: string[]
  sourceUrl?: string
  scope: string
  attemptId?: string
  completedAt?: string | null
}

function clip(value: string, max: number): string {
  const text = value.replace(/\s+/g, ' ').trim()
  if (text.length <= max) return text
  return `${text.slice(0, max - 1)}…`
}

function readPayload(attempt: Attempt): AttemptPayload {
  try {
    const parsed = JSON.parse(attempt.payloadJson || '{}') as AttemptPayload & {
      questions?: unknown
    }
    const questions = Array.isArray(parsed.questions)
      ? parsed.questions.flatMap((item, index) => {
          if (!item || typeof item !== 'object') return []
          const q = item as Record<string, unknown>
          const stem = String(q.stem ?? q.prompt ?? q.question ?? '').trim()
          if (!stem) return []
          const optionsRaw = q.options ?? q.choices
          const question: AttemptQuestion = {
            id: String(q.id ?? `q-${index + 1}`),
            type: String(q.type ?? 'multiple_choice'),
            stem,
          }
          if (Array.isArray(optionsRaw)) {
            question.options = optionsRaw.map((o) => String(o))
          }
          if (Number.isInteger(q.correctIndex)) {
            question.correctIndex = Number(q.correctIndex)
          }
          if (Array.isArray(q.correctIndexes)) {
            question.correctIndexes = q.correctIndexes
              .map((i) => Number(i))
              .filter((i) => Number.isInteger(i) && i >= 0)
          }
          if (q.correctAnswer != null) question.correctAnswer = String(q.correctAnswer)
          if (q.explanation != null) question.explanation = String(q.explanation)
          if (Number.isInteger(q.domainNumber)) {
            question.domainNumber = Number(q.domainNumber)
          }
          if (q.domain != null && String(q.domain).trim()) {
            question.domain = String(q.domain).trim()
          }
          if (Array.isArray(q.tags)) {
            question.tags = q.tags.map(String).map((t) => t.trim()).filter(Boolean)
          }
          if (q.sourceUrl != null && String(q.sourceUrl).trim()) {
            question.sourceUrl = String(q.sourceUrl).trim()
          }
          if (q.notes != null && String(q.notes).trim()) {
            question.notes = String(q.notes).trim()
          }
          return [question]
        })
      : []
    return {
      ...parsed,
      questions,
      answers:
        parsed.answers && typeof parsed.answers === 'object'
          ? (parsed.answers as Record<string, string>)
          : {},
      grades: Array.isArray(parsed.grades) ? parsed.grades : [],
    }
  } catch {
    return {}
  }
}

/** First official docs URL on the bank item or its explanation/notes, when present. */
export function officialSourceUrlFromQuestion(
  question: Pick<AttemptQuestion, 'sourceUrl' | 'explanation' | 'notes'>,
): string | undefined {
  const direct = question.sourceUrl?.trim()
  if (direct && isAllowedOfficialDocUrl(direct)) return direct
  const fromNotes = sourceUrlsFromNotes(
    [question.notes, question.explanation].filter(Boolean) as string[],
  )
  return fromNotes[0]
}

export function domainLabelForQuestion(
  question: Pick<AttemptQuestion, 'domainNumber' | 'domain'>,
): string | undefined {
  if (
    typeof question.domainNumber === 'number' &&
    Number.isInteger(question.domainNumber) &&
    question.domainNumber >= 1
  ) {
    return `Domain ${question.domainNumber}`
  }
  const domain = question.domain?.trim()
  return domain || undefined
}

export function isQuestionMiss(
  question: AttemptQuestion,
  answer: string,
  grade: AttemptGrade | undefined,
): boolean {
  if (isObjectiveType(question.type)) {
    return isObjectiveCorrect(answer, question) === false
  }
  return grade != null && typeof grade.score === 'number' && grade.score < WRITTEN_MISS_THRESHOLD
}

function shownAnswer(question: AttemptQuestion, answer: string): string {
  if (question.type === 'multi_select') {
    return formatSelectedOptions(question.options ?? [], answer)
  }
  return answer.trim()
}

function keyedAnswer(question: AttemptQuestion): string {
  if (isObjectiveType(question.type)) {
    return correctOptionText(question) || question.correctAnswer?.trim() || ''
  }
  return question.correctAnswer?.trim() || ''
}

/** Collect misses from one attempt payload (newest questions first). */
export function collectMissesFromPayload(
  attempt: Attempt,
  payload: AttemptPayload = readPayload(attempt),
): AttemptMiss[] {
  const questions = payload.questions ?? []
  const answers = payload.answers ?? {}
  const gradeById = new Map((payload.grades ?? []).map((g) => [g.id, g] as const))
  const out: AttemptMiss[] = []
  for (const question of questions) {
    const answer = answers[question.id] ?? ''
    const grade = gradeById.get(question.id)
    if (!isQuestionMiss(question, answer, grade)) continue
    const tags = Array.isArray(question.tags)
      ? question.tags.map(String).map((t) => t.trim()).filter(Boolean)
      : []
    out.push({
      stem: question.stem.trim(),
      userAnswer: shownAnswer(question, answer) || '(blank)',
      correctAnswer: keyedAnswer(question),
      domainLabel: domainLabelForQuestion(question),
      tags,
      sourceUrl: officialSourceUrlFromQuestion(question),
      scope: attempt.scope?.trim() || 'practice',
      attemptId: attempt.id ?? undefined,
      completedAt: attempt.completedAt,
    })
  }
  return out
}

/**
 * Recent misses across attempts (most recent attempts first).
 * Caps count so personalization stays inside the summary budget.
 */
export function collectRecentMisses(
  attempts: Attempt[],
  limit = MAX_MISSES_IN_SUMMARY,
): AttemptMiss[] {
  const out: AttemptMiss[] = []
  for (const attempt of attempts) {
    for (const miss of collectMissesFromPayload(attempt)) {
      out.push(miss)
      if (out.length >= limit) return out
    }
  }
  return out
}

/**
 * Keep misses that share a domain label, tag, or scope with the topic string
 * (case-insensitive substring either way).
 */
export function filterMissesForTopic(
  misses: AttemptMiss[],
  topic: string,
): AttemptMiss[] {
  const needle = topic.replace(/\s+/g, ' ').trim().toLowerCase()
  if (!needle) return []
  return misses.filter((miss) => {
    const haystacks = [
      miss.domainLabel,
      miss.scope,
      ...miss.tags,
    ]
      .map((value) => value?.replace(/\s+/g, ' ').trim().toLowerCase())
      .filter((value): value is string => Boolean(value))
    return haystacks.some(
      (hay) => hay.includes(needle) || needle.includes(hay),
    )
  })
}

/** Compact multi-line block for the Tutor personalization summary. */
export function formatMissesForPersonalization(misses: AttemptMiss[]): string {
  if (misses.length === 0) return ''
  const lines = [
    'Recent practice misses (when the student asks about a miss: explain from any official Source URL or course excerpt below, contrast their choice with the correct one, suggest one targeted practice drill, and cite the source; do not invent keys or AWS facts):',
  ]
  for (const miss of misses) {
    lines.push(`- Stem: ${clip(miss.stem, 140)}`)
    lines.push(
      `  Chose: ${clip(miss.userAnswer, 100)} | Correct: ${
        miss.correctAnswer ? clip(miss.correctAnswer, 100) : '(not stored)'
      }`,
    )
    const meta = [
      miss.domainLabel,
      miss.tags.length ? miss.tags.slice(0, 4).join(', ') : null,
    ].filter(Boolean)
    if (meta.length) lines.push(`  Domain/tags: ${meta.join('; ')}`)
    if (miss.sourceUrl) lines.push(`  Source: ${miss.sourceUrl}`)
  }
  return lines.join('\n')
}

/**
 * One-line personalization pointer when Tool: recent_miss already carries
 * full stems / choices / Source URLs (avoids duplicating into the 5k summary).
 */
export function formatMissesPointerForPersonalization(count: number): string {
  if (count <= 0) return ''
  return `Recent practice misses (${count}): full stems, choices, and official Source URLs are in Tool: recent_miss — cite those [src-N] entries; do not invent keys or AWS facts.`
}

/** Citable source rows produced alongside Tool: recent_miss. */
export type RecentMissToolSource = {
  id: string
  kind: 'external' | 'profile'
  label: string
  detail?: string
  excerpt?: string
  href?: string
}

/**
 * Tagged, citable recent_miss tool block for runTutorTools.
 * Assigns one [src-N] per miss via nextId; never invents Source URLs.
 */
export function formatRecentMissToolBlock(
  misses: AttemptMiss[],
  nextId: () => string,
): { block: string; sources: RecentMissToolSource[] } {
  if (misses.length === 0) {
    return { block: '', sources: [] }
  }
  const sources: RecentMissToolSource[] = []
  const entries: string[] = []
  for (const miss of misses) {
    const id = nextId()
    const stem = clip(miss.stem, 200)
    const chose = clip(miss.userAnswer, 160)
    const correct = miss.correctAnswer
      ? clip(miss.correctAnswer, 160)
      : '(not stored)'
    const domain = miss.domainLabel?.trim() || undefined
    const href = miss.sourceUrl?.trim()
    const hasOfficial = Boolean(href && /^https:\/\//i.test(href))
    const excerptLines = [
      `Missed question: ${stem}`,
      `Student chose: ${chose}`,
      `Correct: ${correct}`,
      domain ? `Domain: ${domain}` : null,
      hasOfficial ? `Official source: ${href}` : null,
    ].filter(Boolean) as string[]
    const excerpt = excerptLines.join('\n')
    sources.push({
      id,
      kind: hasOfficial ? 'external' : 'profile',
      label: domain
        ? `Practice miss (${domain})`
        : `Practice miss (${clip(miss.scope, 40) || 'practice'})`,
      detail: miss.tags.length
        ? miss.tags.slice(0, 4).join(', ')
        : 'Owner-private recent practice miss',
      excerpt: excerpt.slice(0, 500),
      href: hasOfficial ? href : '/settings',
    })
    entries.push(`[${id}] ${excerpt}`)
  }
  const block = [
    '### Tool: recent_miss',
    'Recent practice misses from the student’s attempts. When explaining a miss: contrast their choice with the correct one, ground on any Official source URL or course excerpt already provided, suggest one targeted practice drill, and cite the [src-N] id. Do not invent keys or AWS facts.',
    entries.join('\n\n'),
  ].join('\n')
  return { block, sources }
}
