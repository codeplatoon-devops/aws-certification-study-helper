/**
 * Deduped facts from validated CLF/AIF bank review notes.
 * These are not answer keys. Each fact cites an official AWS documentation page.
 * The tutor uses them when a student upload is too short to answer.
 */
import { normalizeAnswerText } from './grading.ts'
import facts from './officialKnowledge.json' with { type: 'json' }

export type OfficialFact = {
  id: string
  cert: 'clf' | 'aif'
  fact: string
  sourceUrl: string
}

const CATALOG = facts as OfficialFact[]

const QUERY_STOP = new Set([
  'what', 'when', 'where', 'which', 'with', 'from', 'that', 'this', 'have',
  'does', 'about', 'into', 'your', 'their', 'there', 'would', 'could',
  'should', 'each',
])

function contentTokens(text: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const token of normalizeAnswerText(text).split(' ').filter(Boolean)) {
    let word = token
    if (word.length > 5 && word.endsWith('s') && !word.endsWith('ss')) {
      word = word.slice(0, -1)
    }
    if (word.length < 4 || QUERY_STOP.has(word)) continue
    if (seen.has(word)) continue
    seen.add(word)
    out.push(word)
  }
  return out
}

function scoreFact(queryTokens: string[], fact: OfficialFact): number {
  // Score fact text only — URL path tokens (amazon, latest, guide, concepts)
  // are too common and mis-rank unrelated excerpts.
  const hay = new Set(contentTokens(fact.fact))
  let score = 0
  for (const token of queryTokens) {
    if (hay.has(token)) score += 3
  }
  if (score === 0) return 0
  if (/^current aws (practice|fundamentals|pricing)/i.test(fact.fact)) score -= 2
  if (/\b(contain|caches|secures|means|failover|designed)\b/i.test(fact.fact)) {
    score += 2
  }
  // Prefer concrete service facts over generic whitepaper blurbs.
  if (/\b(cloudtrail|cloudwatch|config|iam|vpc|s3|ec2|lambda)\b/i.test(fact.fact)) {
    score += 2
  }
  return score
}

/** Best validated-bank facts for a tutor question. Empty when nothing overlaps. */
export function searchOfficialKnowledge(query: string, limit = 3): OfficialFact[] {
  const queryTokens = contentTokens(query)
  if (queryTokens.length === 0) return []
  return CATALOG
    .map((fact) => ({ fact, score: scoreFact(queryTokens, fact) }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, limit))
    .map((row) => row.fact)
}

/** True when an upload stops before the sentence finishes, as in "contains multipl". */
export function excerptLooksCutOff(text: string): boolean {
  const trimmed = text.replace(/\s+/g, ' ').trim()
  if (!trimmed) return false
  if (/\[truncated/i.test(trimmed)) return true
  return !/[.!?]["']?$/.test(trimmed)
}
