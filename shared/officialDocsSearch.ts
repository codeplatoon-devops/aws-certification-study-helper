/**
 * Bounded official AWS documentation retrieval for the tutor.
 *
 * Design choice (fits Lambda/AppSync budget + browser CORS):
 * - Primary path: curated allowlisted URL index with short offline excerpts
 *   (`officialDocsIndex.json`). Deterministic, works in tests and in the
 *   browser without network — AWS docs HTML is CORS-blocked from the client.
 * - Optional path: inject `fetchHtml` to pull allowlisted pages and extract a
 *   short query-relevant passage. Fail soft (curated excerpt or skip) on
 *   timeout/error. No arbitrary web search, exam dumps, or commercial books.
 * - Cap: top 2–3 passages, ≤ ~800 tokens (~3200 chars) total.
 */

import { normalizeAnswerText } from './grading.ts'
import { htmlToText } from './docSnapshots.ts'
import index from './officialDocsIndex.json' with { type: 'json' }

export type OfficialDocExcerpt = {
  fact: string
  sourceUrl: string
  title?: string
}

export type OfficialDocsIndexEntry = {
  id: string
  title: string
  url: string
  keywords: string[]
  excerpt: string
}

export type OfficialDocsSearchOptions = {
  /** Injected HTML fetch (Lambda/tests). Browser should omit — AWS docs block CORS. */
  fetchHtml?: (url: string, signal: AbortSignal) => Promise<string>
  /** Per-URL fetch budget. Default 2500 ms. */
  timeoutMs?: number
  /** Skip network even when fetchHtml is set. */
  offlineOnly?: boolean
  /** Drop URLs already injected from the static bank catalog. */
  excludeUrls?: Iterable<string>
}

/** Hosts trusted for tutor grounding (docs + marketing official pages). */
export const OFFICIAL_DOC_HOSTS = new Set([
  'docs.aws.amazon.com',
  'aws.amazon.com',
  'www.aws.amazon.com',
])

export const MAX_LIVE_DOCS = 3
/** ~800 tokens of English prose. */
export const MAX_TOTAL_EXCERPT_CHARS = 3200
export const MAX_SINGLE_EXCERPT_CHARS = 1100
export const DEFAULT_FETCH_TIMEOUT_MS = 2500

const CATALOG = (index as OfficialDocsIndexEntry[]).filter((row) =>
  isAllowedOfficialDocUrl(row.url),
)

const QUERY_STOP = new Set([
  'what', 'when', 'where', 'which', 'with', 'from', 'that', 'this', 'have',
  'does', 'about', 'into', 'your', 'their', 'there', 'would', 'could',
  'should', 'each', 'explain', 'quiz', 'like', 'keep', 'short', 'cite',
  'source', 'tell', 'more', 'amazon', 'aws', // too common across every page title
])

/** Short service codes that must survive the usual 4-char token floor. */
const SHORT_SERVICE_TOKENS = new Set([
  'vpc', 'iam', 'ec2', 's3', 'rds', 'elb', 'efs', 'ebs', 'sqs', 'sns',
  'kms', 'emr', 'eks', 'ecs', 'ami', 'az', 'acl', 'nacl', 'cdn', 'dns',
  'ou', 'scp', 'ai',
])

function contentTokens(text: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const token of normalizeAnswerText(text).split(' ').filter(Boolean)) {
    let word = token
    if (word.length > 5 && word.endsWith('s') && !word.endsWith('ss')) {
      word = word.slice(0, -1)
    }
    const shortOk = SHORT_SERVICE_TOKENS.has(word)
    if ((!shortOk && word.length < 4) || QUERY_STOP.has(word)) continue
    if (seen.has(word)) continue
    seen.add(word)
    out.push(word)
  }
  return out
}

function canonicalizeUrl(raw: string): string {
  try {
    const url = new URL(raw.trim())
    url.hash = ''
    if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
      url.pathname = url.pathname.slice(0, -1)
    }
    return url.toString()
  } catch {
    return raw.trim()
  }
}

/** True only for https URLs on the official AWS docs / aws.amazon.com allowlist. */
export function isAllowedOfficialDocUrl(raw: string): boolean {
  try {
    const url = new URL(raw.trim())
    if (url.protocol !== 'https:') return false
    const host = url.hostname.toLowerCase().replace(/^www\./, '')
    if (host === 'docs.aws.amazon.com') return true
    if (host === 'aws.amazon.com') return true
    return false
  } catch {
    return false
  }
}

function scoreEntry(queryTokens: string[], entry: OfficialDocsIndexEntry): number {
  const keywords = entry.keywords
    .map((k) => normalizeAnswerText(k))
    .filter((k) => k.length >= 3)
  const keywordSet = new Set(keywords)
  const titleTokens = new Set(contentTokens(entry.title))
  const excerptTokens = new Set(contentTokens(entry.excerpt))
  let score = 0
  for (const token of queryTokens) {
    if (keywordSet.has(token)) score += 6
    else if (titleTokens.has(token)) score += 4
    else if (excerptTokens.has(token)) score += 2
    else {
      for (const key of keywords) {
        if (key.startsWith(token) || token.startsWith(key)) {
          score += 2
          break
        }
      }
    }
  }
  return score
}

function trimToBudget(text: string, maxChars: number): string {
  const cleaned = text.replace(/\s+/g, ' ').trim()
  if (cleaned.length <= maxChars) return cleaned
  const slice = cleaned.slice(0, maxChars)
  const lastStop = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('; '))
  if (lastStop > maxChars * 0.5) return slice.slice(0, lastStop + 1).trim()
  return `${slice.trim()}…`
}

/** Prefer a window around the first query hit; fall back to the start of the page. */
export function excerptFromPageText(
  pageText: string,
  query: string,
  maxChars = MAX_SINGLE_EXCERPT_CHARS,
): string {
  const plain = pageText.replace(/\s+/g, ' ').trim()
  if (!plain) return ''
  const tokens = contentTokens(query)
  const lower = plain.toLowerCase()
  let start = 0
  for (const token of tokens) {
    const at = lower.indexOf(token)
    if (at >= 0) {
      start = Math.max(0, at - Math.floor(maxChars / 4))
      break
    }
  }
  return trimToBudget(plain.slice(start), maxChars)
}

async function maybeFetchExcerpt(
  entry: OfficialDocsIndexEntry,
  query: string,
  options: OfficialDocsSearchOptions,
): Promise<string> {
  const curated = trimToBudget(entry.excerpt, MAX_SINGLE_EXCERPT_CHARS)
  if (options.offlineOnly || !options.fetchHtml) return curated

  const timeoutMs = options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const html = await options.fetchHtml(entry.url, controller.signal)
    if (!html?.trim()) return curated
    const text = htmlToText(html)
    const live = excerptFromPageText(text, query)
    return live || curated
  } catch {
    return curated
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Rank curated allowlisted docs for a tutor query.
 * Returns at most `limit` (capped at 3) short excerpts. Empty when nothing overlaps.
 */
export async function searchOfficialAwsDocs(
  query: string,
  limit = 3,
  options: OfficialDocsSearchOptions = {},
): Promise<OfficialDocExcerpt[]> {
  const queryTokens = contentTokens(query)
  if (queryTokens.length === 0) return []

  const exclude = new Set(
    [...(options.excludeUrls ?? [])]
      .map(canonicalizeUrl)
      .filter(Boolean),
  )

  const capped = Math.min(MAX_LIVE_DOCS, Math.max(1, limit))
  const ranked = CATALOG
    .filter((entry) => isAllowedOfficialDocUrl(entry.url))
    .filter((entry) => !exclude.has(canonicalizeUrl(entry.url)))
    .map((entry) => ({ entry, score: scoreEntry(queryTokens, entry) }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id))
    .slice(0, capped)

  const out: OfficialDocExcerpt[] = []
  let usedChars = 0
  for (const { entry } of ranked) {
    const remaining = MAX_TOTAL_EXCERPT_CHARS - usedChars
    if (remaining < 80) break
    const fact = trimToBudget(
      await maybeFetchExcerpt(entry, query, options),
      Math.min(MAX_SINGLE_EXCERPT_CHARS, remaining),
    )
    if (!fact) continue
    if (!isAllowedOfficialDocUrl(entry.url)) continue
    out.push({
      fact,
      sourceUrl: canonicalizeUrl(entry.url),
      title: entry.title,
    })
    usedChars += fact.length
  }
  return out
}

/** Test helper: expose filtered catalog size. */
export function officialDocsIndexSize(): number {
  return CATALOG.length
}
