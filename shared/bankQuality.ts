/**
 * Offline bank quality helpers. A batch job can score items without the
 * 12-second draw budget. Staff still change status; two model disagreements
 * only recommend needs_edit.
 */
import { sourceUrlsFromNotes } from './docSnapshots.ts'
import { normalizeAnswerText } from './grading.ts'
import { isAllowedOfficialDocUrl } from './officialDocUrl.ts'

export type QualityItem = {
  id: string
  stem: string
  options: string[]
  correctIndexes: number[]
  sourceUrl?: string
}

export type StructuralIssue = { id: string; reason: string }

export function structuralQualityIssues(item: QualityItem): StructuralIssue[] {
  const issues: StructuralIssue[] = []
  if (item.options.length < 2) {
    issues.push({ id: item.id, reason: 'fewer than two options' })
  }
  if (item.correctIndexes.length === 0) {
    issues.push({ id: item.id, reason: 'missing answer key' })
  }
  if (
    item.correctIndexes.some(
      (index) => index < 0 || index >= item.options.length,
    )
  ) {
    issues.push({ id: item.id, reason: 'answer key is out of range' })
  }
  const unique = new Set(item.options.map((option) => normalizeAnswerText(option)))
  if (unique.size !== item.options.length) {
    issues.push({ id: item.id, reason: 'duplicate options' })
  }
  if (item.sourceUrl && !isAllowedOfficialDocUrl(item.sourceUrl)) {
    issues.push({
      id: item.id,
      reason: 'cite is not an official docs.aws.amazon.com or aws.amazon.com URL',
    })
  }
  return issues
}

export type ModelVerdict = {
  model: string
  ok: boolean
  reason?: string
}

/** Recommend staff review only when two independent models reject the key. */
export function recommendNeedsEdit(verdicts: readonly ModelVerdict[]): boolean {
  const rejects = new Set(
    verdicts.filter((row) => row.ok === false).map((row) => row.model),
  )
  return rejects.size >= 2
}

export function inventedDocUrl(url: string | undefined): boolean {
  if (!url?.trim()) return false
  return !isAllowedOfficialDocUrl(url)
}

export type ManifestQualityItem = {
  id: string
  status?: string
  notes?: string
}

/** Cite and status checks for a validated-manifest row that has no stem. */
export function manifestQualityIssues(
  item: ManifestQualityItem,
): StructuralIssue[] {
  const issues: StructuralIssue[] = []
  if (item.status && item.status !== 'valid') return issues
  const notes = item.notes ?? ''
  const urls = sourceUrlsFromNotes([notes])
  if (urls.length === 0) {
    issues.push({ id: item.id, reason: 'valid item has no official Source cite' })
  }
  for (const url of urls) {
    if (inventedDocUrl(url)) {
      issues.push({
        id: item.id,
        reason: 'cite is not an official docs.aws.amazon.com or aws.amazon.com URL',
      })
    }
  }
  return issues
}

export type QualityReportRow = {
  id: string
  structural: StructuralIssue[]
  recommendNeedsEdit: boolean
  reasons: string[]
}

export type ManifestMatchRow = {
  id: string
  cert: string
  file?: string
  question_number?: number
  ingestFile?: string
}

export type CsvMatchIndex = Map<string, QualityItem>

/** Stable key for a CSV row: cert + file + question_number. */
export function csvMatchKey(
  cert: string,
  file: string,
  questionNumber: number,
): string {
  return `${cert}:${file}:${questionNumber}`
}

export function indexCsvQualityItems(
  rows: Array<QualityItem & { cert?: string; file?: string; questionNumber?: number }>,
): CsvMatchIndex {
  const index: CsvMatchIndex = new Map()
  for (const row of rows) {
    if (row.id) index.set(row.id, row)
    if (row.cert && row.file && Number.isInteger(row.questionNumber)) {
      index.set(csvMatchKey(row.cert, row.file, Number(row.questionNumber)), row)
    }
  }
  return index
}

/** Match a validated manifest row to a CSV stem/key by cert, file, and number. */
export function matchManifestCsvItem(
  row: ManifestMatchRow,
  index: CsvMatchIndex,
): QualityItem | null {
  if (row.cert && row.ingestFile && Number.isInteger(row.question_number)) {
    const patched = index.get(
      csvMatchKey(row.cert, row.ingestFile, Number(row.question_number)),
    )
    if (patched) return patched
  }
  if (row.id && index.has(row.id)) return index.get(row.id) ?? null
  if (row.cert && row.file && Number.isInteger(row.question_number)) {
    const hit = index.get(
      csvMatchKey(row.cert, row.file, Number(row.question_number)),
    )
    if (hit) return hit
  }
  return null
}

export function stemKeyChecksRan(input: {
  csvFilesFound: number
  csvMatched: number
}): boolean {
  return input.csvFilesFound > 0 && input.csvMatched > 0
}

export function qualityReportRow(
  item: QualityItem,
  verdicts: readonly ModelVerdict[] = [],
): QualityReportRow {
  const structural = structuralQualityIssues(item)
  const reasons = [
    ...structural.map((issue) => issue.reason),
    ...verdicts
      .filter((row) => !row.ok)
      .map((row) => `${row.model}: ${row.reason ?? 'disagreed with the key'}`),
  ]
  return {
    id: item.id,
    structural,
    recommendNeedsEdit: recommendNeedsEdit(verdicts),
    reasons,
  }
}
