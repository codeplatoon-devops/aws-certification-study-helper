/**
 * Official-doc snapshots used to ground a fresh cohort question set.
 * Page text lives in S3 under DOC_SNAPSHOT_PREFIX and expires after
 * DOC_SNAPSHOT_TTL_DAYS. The URL list in question-banks/doc-sources.json
 * stays in git so a moved page can be retargeted.
 */

import { isAllowedOfficialDocUrl } from './officialDocUrl.ts'

export const DOC_SNAPSHOT_PREFIX = 'doc-snapshots/'
/** Between cohorts. Re-upload before this many days if a class is still running. */
export const DOC_SNAPSHOT_TTL_DAYS = 21

export type DocSourceStatus = 'active' | 'missing'

export type DocSource = {
  /** Stable id. Does not change when the URL moves. */
  id: string
  url: string
  previousUrls: string[]
  status: DocSourceStatus
  /** Last HTML title, used to search for a page that 404s. */
  title?: string
  lastError?: string
}

export type DocFetchClass =
  | { kind: 'ok'; url: string }
  | { kind: 'redirected'; from: string; url: string }
  | { kind: 'missing'; url: string; status: number }

const SOURCE_RE = /Sources?:\s*([\s\S]*?)(?=(?:Sources?:)|$)/gi
const URL_RE = /https:\/\/\S+/g

/** Official doc URLs cited on valid bank-review notes. */
export function sourceUrlsFromNotes(notes: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const note of notes) {
    for (const match of note.matchAll(SOURCE_RE)) {
      for (const raw of (match[1] ?? '').matchAll(URL_RE)) {
        const url = cleanDocUrl(raw[0] ?? '')
        if (!url || seen.has(url) || !isAllowedOfficialDocUrl(url)) continue
        seen.add(url)
        out.push(url)
      }
    }
  }
  return out
}

export function cleanDocUrl(raw: string): string {
  return raw.trim().replace(/[)\].,]+$/g, '')
}

/** Compare URLs without a trailing slash or a fragment. */
export function canonicalDocUrl(raw: string): string {
  try {
    const url = new URL(cleanDocUrl(raw))
    url.hash = ''
    if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
      url.pathname = url.pathname.slice(0, -1)
    }
    return url.toString()
  } catch {
    return cleanDocUrl(raw)
  }
}

export function sourceIdForUrl(raw: string): string {
  const url = new URL(canonicalDocUrl(raw))
  const host = url.hostname.replace(/^www\./, '').replace(/\.amazon\.com$/, '')
  const path = url.pathname
    .split('/')
    .filter((part) => part && part.toLowerCase() !== 'latest')
    .slice(-3)
    .join('-')
  const slug = `${host}-${path}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return slug.slice(0, 80) || 'doc-source'
}

export function classifyDocFetch(
  requested: string,
  status: number,
  finalUrl: string,
): DocFetchClass {
  if (status < 200 || status >= 400) {
    return { kind: 'missing', url: canonicalDocUrl(requested), status }
  }
  const from = canonicalDocUrl(requested)
  const to = canonicalDocUrl(finalUrl || requested)
  if (from !== to) return { kind: 'redirected', from, url: to }
  return { kind: 'ok', url: to }
}

/** Keep the old URL and point the source at the page AWS now serves. */
export function rememberMovedUrl(source: DocSource, finalUrl: string): DocSource {
  const next = canonicalDocUrl(finalUrl)
  const current = canonicalDocUrl(source.url)
  if (next === current) {
    return { ...source, url: next, status: 'active', lastError: undefined }
  }
  const previous = new Set(source.previousUrls.map(canonicalDocUrl))
  previous.add(current)
  previous.delete(next)
  return {
    ...source,
    url: next,
    previousUrls: [...previous],
    status: 'active',
    lastError: undefined,
  }
}

export function markDocMissing(source: DocSource, status: number): DocSource {
  return {
    ...source,
    status: 'missing',
    lastError: `HTTP ${status}. The page moved or was removed. Set url to the new AWS page and run docs:refresh again.`,
  }
}

export function snapshotObjectKey(sourceId: string, fetchedOn: string): string {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(fetchedOn) ? fetchedOn : 'undated'
  const id = sourceId.replace(/[^a-z0-9-]+/gi, '').slice(0, 80) || 'doc-source'
  return `${DOC_SNAPSHOT_PREFIX}${day}/${id}.txt`
}

export function htmlToText(html: string): string {
  const withoutBlocks = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
  const title = withoutBlocks.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ''
  const body = withoutBlocks
    .replace(/<title[\s\S]*?<\/title>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
  const text = `${decodeBasic(title)}\n${decodeBasic(body)}`
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
  return text
}

function decodeBasic(value: string): string {
  return value.replace(/&#(\d+);/g, (_, code: string) => {
    const n = Number(code)
    return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''
  })
}

export function pageTitle(text: string): string {
  const line = text.split('\n').map((part) => part.trim()).find(Boolean) ?? ''
  return line.slice(0, 180)
}
