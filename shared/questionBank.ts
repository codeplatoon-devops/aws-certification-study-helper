/**
 * CSV question-bank parsing and structural validation.
 * Student Practice may only draw items with status === 'valid' from manifests.
 */

import { normalizeAnswerText } from './grading.ts'

export type CertTrack = 'clf' | 'aif'

export type BankItemStatus =
  | 'valid'
  | 'needs_edit'
  | 'retire'
  | 'pending_review'
  | 'quarantined'

export type BankCsvRow = {
  question_number: string
  question: string
  correct_choices: string
  incorrect_choices: string
  metadata: string
  explanations: string
  tags: string
  cert?: string
  domain?: string
  contributor?: string
  license_note?: string
}

export type ParsedBankQuestion = {
  questionNumber: number
  stem: string
  correctChoices: string[]
  incorrectChoices: string[]
  options: string[]
  /** Indices into `options` that are correct (set equality for scoring). */
  correctIndexes: number[]
  multiSelect: boolean
  metadata: Record<string, unknown>
  explanations: string[]
  tags: string[]
  cert?: CertTrack
  domain?: string
  contributor?: string
  licenseNote?: string
}

export type ParseIssue = { field?: string; reason: string }

export type ParseResult =
  | { ok: true; question: ParsedBankQuestion }
  | { ok: false; issues: ParseIssue[] }

const REQUIRED_COLUMNS = [
  'question_number',
  'question',
  'correct_choices',
  'incorrect_choices',
  'metadata',
  'explanations',
  'tags',
] as const

const CHOOSE_N_RE = /\bchoose\s+(two|three|2|3)\b/i

function parseJsonArray(raw: string, field: string): { ok: true; value: string[] } | { ok: false; reason: string } {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) return { ok: false, reason: `${field} is empty` }
  try {
    const parsed = JSON.parse(trimmed) as unknown
    if (!Array.isArray(parsed)) return { ok: false, reason: `${field} is not a JSON array` }
    const value = parsed.map((x) => String(x).trim()).filter(Boolean)
    return { ok: true, value }
  } catch {
    return { ok: false, reason: `${field} is not valid JSON` }
  }
}

function parseJsonObject(raw: string, field: string): { ok: true; value: Record<string, unknown> } | { ok: false; reason: string } {
  const trimmed = (raw ?? '').trim() || '{}'
  try {
    const parsed = JSON.parse(trimmed) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, reason: `${field} is not a JSON object` }
    }
    return { ok: true, value: parsed as Record<string, unknown> }
  } catch {
    return { ok: false, reason: `${field} is not valid JSON` }
  }
}

/** A Choose TWO/THREE stem must match the number of correct choices. */
export function claimedChooseCount(stem: string): number | null {
  const match = stem.match(CHOOSE_N_RE)
  if (!match) return null
  const word = match[1].toLowerCase()
  return word === 'two' || word === '2' ? 2 : 3
}

export function detectMultiSelect(_stem: string, correctCount: number): boolean {
  return correctCount > 1
}

export function normalizeCert(raw: string | undefined): CertTrack | undefined {
  if (!raw) return undefined
  const v = raw.trim().toLowerCase()
  if (v === 'clf' || v === 'ccp' || v === 'clf-c02') return 'clf'
  if (v === 'aif' || v === 'aip' || v === 'aif-c01') return 'aif'
  return undefined
}

/** Known HTML tags only — keep AWS placeholders like &lt;bucket-name&gt;. */
const BANK_HTML_TAG_RE =
  /<\/?(?:br|b|i|em|strong|p|span|div|u|s|ul|ol|li|hr|sub|sup)\b[^>]*>/gi

/**
 * Strip HTML line breaks and simple tags from bank stems/options so students
 * never see literal &lt;br/&gt; in the UI. Keeps text as plain study content.
 */
export function sanitizeBankText(value: string): string {
  return String(value ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(BANK_HTML_TAG_RE, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .trim()
}

/**
 * Parse one CSV data row (already split into a record).
 * Options are correct choices first, then incorrect (stable for fixtures);
 * Practice UIs should shuffle for students.
 */
export function parseBankRow(row: BankCsvRow): ParseResult {
  const issues: ParseIssue[] = []
  const stem = sanitizeBankText(String(row.question ?? ''))
  if (!stem) issues.push({ field: 'question', reason: 'empty stem' })

  const n = Number(String(row.question_number ?? '').trim())
  if (!Number.isInteger(n) || n < 1) {
    issues.push({ field: 'question_number', reason: 'must be a positive integer' })
  }

  const correct = parseJsonArray(row.correct_choices, 'correct_choices')
  if (!correct.ok) issues.push({ field: 'correct_choices', reason: correct.reason })
  else if (correct.value.length === 0) {
    issues.push({ field: 'correct_choices', reason: 'need at least one correct choice' })
  }

  const incorrect = parseJsonArray(row.incorrect_choices, 'incorrect_choices')
  if (!incorrect.ok) issues.push({ field: 'incorrect_choices', reason: incorrect.reason })

  const meta = parseJsonObject(row.metadata ?? '{}', 'metadata')
  if (!meta.ok) issues.push({ field: 'metadata', reason: meta.reason })

  const explanations = parseJsonArray(row.explanations?.trim() ? row.explanations : '[]', 'explanations')
  if (!explanations.ok) issues.push({ field: 'explanations', reason: explanations.reason })

  const tags = parseJsonArray(row.tags?.trim() ? row.tags : '[]', 'tags')
  if (!tags.ok) issues.push({ field: 'tags', reason: tags.reason })

  if (issues.length > 0 || !correct.ok || !incorrect.ok) {
    return { ok: false, issues }
  }

  const correctChoices = correct.value.map(sanitizeBankText).filter(Boolean)
  const incorrectChoices = incorrect.value.map(sanitizeBankText).filter(Boolean)
  const options = [...correctChoices, ...incorrectChoices]
  if (options.length < 2) {
    return { ok: false, issues: [{ reason: 'need at least 2 total options' }] }
  }
  if (correctChoices.length === 0) {
    return {
      ok: false,
      issues: [{ field: 'correct_choices', reason: 'need at least one correct choice' }],
    }
  }

  const seen = new Set<string>()
  for (const opt of options) {
    const key = normalizeAnswerText(opt)
    if (seen.has(key)) {
      return { ok: false, issues: [{ reason: `duplicate option text: ${opt}` }] }
    }
    seen.add(key)
  }

  const claimed = claimedChooseCount(stem)
  if (claimed !== null && claimed !== correctChoices.length) {
    return {
      ok: false,
      issues: [
        {
          reason: `stem says choose ${claimed} but has ${correctChoices.length} correct choice(s)`,
        },
      ],
    }
  }

  const correctIndexes = correctChoices.map((_, i) => i)
  const multiSelect = detectMultiSelect(stem, correctChoices.length)
  const cert = normalizeCert(row.cert)

  if (row.cert && !cert) {
    return { ok: false, issues: [{ field: 'cert', reason: 'must be clf or aif when present' }] }
  }

  return {
    ok: true,
    question: {
      questionNumber: n,
      stem,
      correctChoices,
      incorrectChoices,
      options,
      correctIndexes,
      multiSelect,
      metadata: meta.ok ? meta.value : {},
      explanations: explanations.ok
        ? explanations.value.map(sanitizeBankText).filter(Boolean)
        : [],
      tags: tags.ok ? tags.value : [],
      cert,
      domain: row.domain?.trim() || undefined,
      contributor: row.contributor?.trim() || undefined,
      licenseNote: row.license_note?.trim() || undefined,
    },
  }
}

/** Minimal RFC4180-ish CSV parse for bank files (handles quotes and commas). */
export function parseCsv(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const rows: string[][] = []
  let cell = ''
  let row: string[] = []
  let inQuotes = false
  const input = text.replace(/^\uFEFF/, '')

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        cell += ch
      }
      continue
    }
    if (ch === '"') {
      inQuotes = true
      continue
    }
    if (ch === ',') {
      row.push(cell)
      cell = ''
      continue
    }
    if (ch === '\n') {
      row.push(cell)
      cell = ''
      if (row.some((c) => c.length > 0)) rows.push(row)
      row = []
      continue
    }
    if (ch === '\r') continue
    cell += ch
  }
  row.push(cell)
  if (row.some((c) => c.length > 0)) rows.push(row)

  if (rows.length === 0) return { headers: [], rows: [] }
  const headers = rows[0].map((h) => h.trim())
  const records = rows.slice(1).map((cols) => {
    const aligned = alignQuestionCommas(headers, cols)
    const rec: Record<string, string> = {}
    headers.forEach((h, idx) => {
      rec[h] = aligned[idx] ?? ''
    })
    return rec
  })
  return { headers, rows: records }
}

/**
 * Some upstream rows leave the question unquoted. Commas in that stem become
 * extra cells, and the quoted JSON columns shift off the header. Join those
 * extra cells back into `question`. Quoted JSON cells stay intact.
 */
export function alignQuestionCommas(headers: string[], cols: string[]): string[] {
  if (cols.length <= headers.length) return cols
  const questionIndex = headers.indexOf('question')
  if (questionIndex < 0) return cols
  const tailCount = headers.length - questionIndex - 1
  if (tailCount < 1 || cols.length < questionIndex + tailCount + 1) return cols
  const question = cols
    .slice(questionIndex, cols.length - tailCount)
    .join(',')
  return [
    ...cols.slice(0, questionIndex),
    question,
    ...cols.slice(cols.length - tailCount),
  ]
}

export function assertRequiredHeaders(headers: string[]): ParseIssue[] {
  const missing = REQUIRED_COLUMNS.filter((c) => !headers.includes(c))
  return missing.map((field) => ({ field, reason: 'missing required column' }))
}

export type ManifestItem = {
  id: string
  status: BankItemStatus
  file: string
  question_number: number
  notes?: string
}

export type BankManifest = {
  cert: CertTrack
  items: ManifestItem[]
  counts?: Record<string, number>
}

/** Only valid items are eligible for student Practice draws. */
export function drawableItems(manifest: BankManifest): ManifestItem[] {
  return (manifest.items ?? []).filter((i) => i.status === 'valid')
}

export function isDrawableStatus(status: BankItemStatus): boolean {
  return status === 'valid'
}
