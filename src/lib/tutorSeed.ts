import type { Attempt } from './attempts.ts'
import {
  collectRecentMisses,
  filterMissesForTopic,
} from './attemptMisses.ts'
import { isAllowedOfficialDocUrl } from '../../shared/officialDocUrl.ts'

function officialPromptUrl(raw: string | undefined): string | undefined {
  const url = raw?.trim()
  return url && isAllowedOfficialDocUrl(url) ? url : undefined
}

/** Single missed-item hand-off from Attempt Detail. */
export type TutorExplainMissSeed = {
  kind?: 'miss'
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

/** Progress “Explain my weakest domain” multi-miss hand-off. */
export type TutorWeakDomainSeed = {
  kind: 'weak_domain'
  /** Weakest topic/domain label (Practice handoff focus). */
  domainLabel: string
  scope: string
  tags?: string[]
  misses: Array<{
    stem: string
    userAnswer: string
    correctAnswer?: string
    domainLabel?: string
    tags?: string[]
    sourceUrl?: string
  }>
}

export type TutorExplainSeed = TutorExplainMissSeed | TutorWeakDomainSeed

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

export function isWeakDomainSeed(
  seed: TutorExplainSeed,
): seed is TutorWeakDomainSeed {
  return (seed as TutorWeakDomainSeed).kind === 'weak_domain'
}

/** Practice / Flashcards focus from an explain seed (domain, tag, or scope). */
export function handoffTopicFromExplainSeed(
  seed: TutorExplainSeed,
): string | null {
  if (isWeakDomainSeed(seed)) {
    const fromDomain = seed.domainLabel?.trim()
    if (fromDomain) return fromDomain
    const tag = seed.tags?.find((t) => t.trim())
    if (tag) return tag.trim()
    return seed.scope?.trim() || null
  }
  const fromDomain = seed.domainLabel?.trim()
  if (fromDomain) return fromDomain
  const tag = seed.tags?.find((t) => t.trim())
  if (tag) return tag.trim()
  return seed.scope?.trim() || null
}

function clip(value: string, max: number): string {
  const text = value.replace(/\s+/g, ' ').trim()
  if (text.length <= max) return text
  return `${text.slice(0, max - 1)}…`
}

/** Prefill prompt so the Tutor starts from attempt facts, not guesses. */
export function formatExplainPrompt(seed: TutorExplainSeed): string {
  if (isWeakDomainSeed(seed)) return formatWeakDomainPrompt(seed)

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
  const explainSource = officialPromptUrl(seed.sourceUrl)
  if (explainSource) parts.push(`Official source: ${explainSource}`)
  if (seed.rubric) parts.push(`Rubric: ${seed.rubric}`)
  if (seed.explanation) parts.push(`Provided explanation: ${seed.explanation}`)
  parts.push(
    ``,
    `Explain why the correct approach is right, what I likely misunderstood, and one short study tip tied to a practice drill.`,
  )
  return parts.join('\n')
}

/** Multi-miss weak-domain coaching prompt (Progress entry point). */
export function formatWeakDomainPrompt(seed: TutorWeakDomainSeed): string {
  const parts = [
    `Please coach me on my weakest domain from recent practice.`,
    `Use any official AWS excerpt or linked Source URLs below, contrast my choices with the correct ones, suggest one targeted practice drill for this domain, and cite the sources.`,
    `Do not invent AWS facts or answer keys that are not in this message, my materials, or the linked official docs.`,
    ``,
    `Weakest domain/topic: ${seed.domainLabel}`,
    `Scope: ${seed.scope}`,
  ]
  if (seed.tags?.length) parts.push(`Related tags: ${seed.tags.join(', ')}`)

  if (seed.misses.length === 0) {
    parts.push(
      ``,
      `I do not have structured miss details stored yet for this domain. Teach the core ideas for this topic and suggest one short practice drill.`,
    )
    return parts.join('\n')
  }

  parts.push(``, `Recent misses in this domain:`)
  for (const [index, miss] of seed.misses.entries()) {
    parts.push(`(${index + 1}) Stem: ${clip(miss.stem, 180)}`)
    parts.push(`    My answer: ${clip(miss.userAnswer || '(blank)', 120)}`)
    if (miss.correctAnswer) {
      parts.push(`    Correct answer: ${clip(miss.correctAnswer, 120)}`)
    }
    const meta = [
      miss.domainLabel?.trim() || null,
      miss.tags?.length ? miss.tags.join(', ') : null,
    ].filter(Boolean)
    if (meta.length) parts.push(`    Domain/tags: ${meta.join('; ')}`)
    const missSource = officialPromptUrl(miss.sourceUrl)
    if (missSource) {
      parts.push(`    Official source: ${missSource}`)
    }
  }

  const urls = [
    ...new Set(
      seed.misses
        .map((m) => officialPromptUrl(m.sourceUrl))
        .filter((u): u is string => Boolean(u)),
    ),
  ]
  if (urls.length) {
    parts.push(``, `Official sources to prefer:`)
    for (const url of urls) parts.push(`- ${url}`)
  }

  parts.push(
    ``,
    `Summarize the pattern across these misses, explain the correct approaches, and give one short study tip plus a practice drill focused on ${seed.domainLabel}.`,
  )
  return parts.join('\n')
}

const WEAK_DOMAIN_MISS_SCAN = 12
const WEAK_DOMAIN_MISS_LIMIT = 3

/**
 * Build a Progress → Tutor seed for a weak topic/domain and recent misses
 * that match it. Caller supplies the topic (e.g. from buildTopicBreakdown).
 * Returns null when the topic is empty.
 */
export function buildWeakDomainExplainSeed(
  attempts: Attempt[],
  weakTopic: string,
  opts: { missLimit?: number } = {},
): TutorWeakDomainSeed | null {
  const topic = weakTopic.replace(/\s+/g, ' ').trim()
  if (!topic) return null
  const missLimit = opts.missLimit ?? WEAK_DOMAIN_MISS_LIMIT

  const scanned = collectRecentMisses(attempts, WEAK_DOMAIN_MISS_SCAN)
  // Prefer topic-matched misses only. Unrelated recent misses confuse coaching;
  // formatWeakDomainPrompt already handles an empty misses list.
  const matched = filterMissesForTopic(scanned, topic).slice(0, missLimit)

  const tags = [
    ...new Set(matched.flatMap((m) => m.tags).filter(Boolean)),
  ].slice(0, 6)

  return {
    kind: 'weak_domain',
    domainLabel: topic,
    scope: topic,
    tags: tags.length ? tags : undefined,
    misses: matched.map((m) => ({
      stem: m.stem,
      userAnswer: m.userAnswer,
      correctAnswer: m.correctAnswer || undefined,
      domainLabel: m.domainLabel,
      tags: m.tags.length ? m.tags : undefined,
      sourceUrl: officialPromptUrl(m.sourceUrl),
    })),
  }
}
