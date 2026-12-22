/**
 * Build DynamoDB BankItem payloads from contributor CSV rows.
 * Used by scripts/ingest-question-banks.ts (upstream + incoming additive upsert).
 */

import { domainNumberForItem } from './domains.ts'
import { parseBankRow, type BankCsvRow, type BankItemStatus, type CertTrack } from './questionBank.ts'

export const DEFAULT_SOURCE_REPO = 'https://github.com/Bigessfour/aws-certification-study-helper'

export type IngestSeedItem = {
  id: string
  cert: CertTrack
  sourceFile: string
  questionNumber: number
  stem: string
  optionsJson: string
  correctIndexesJson: string
  multiSelect: boolean
  explanationsJson: string
  tagsJson: string
  status: BankItemStatus
  domainNumber: number | null
  sourceRepo: string
  sourceCommit: string
  notes?: string
}

export function bankItemId(
  cert: CertTrack,
  sourceFile: string,
  questionNumber: number,
): string {
  return `${cert}:${sourceFile}:${questionNumber}`
}

export function parseBankId(raw: string): { cert: CertTrack; sourceFile: string; questionNumber: number } | null {
  const trimmed = raw.trim()
  const match = trimmed.match(/^(clf|aif):([^:]+):(\d+)$/)
  if (!match) return null
  return {
    cert: match[1] as CertTrack,
    sourceFile: match[2],
    questionNumber: Number(match[3]),
  }
}

export function inferCertFromPath(dir: string, fileName: string): CertTrack | null {
  const parts = dir.replace(/\\/g, '/').toLowerCase()
  if (parts.includes('/incoming/aif/') || parts.endsWith('/incoming/aif')) return 'aif'
  if (parts.includes('/incoming/clf/') || parts.endsWith('/incoming/clf')) return 'clf'
  if (fileName.toLowerCase().startsWith('aif-') || fileName.toLowerCase().includes('-aif-')) return 'aif'
  if (fileName.toLowerCase().startsWith('clf-') || fileName.toLowerCase().includes('-clf-')) return 'clf'
  return null
}

export function domainNumberFromBankRow(
  cert: CertTrack,
  row: BankCsvRow,
): number | null {
  return domainNumberForItem({
    cert,
    domain: row.domain?.trim() || null,
    tags: row.tags ? tryParseTags(row.tags) : [],
  })
}

function tryParseTags(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.map((x) => String(x)) : []
  } catch {
    return []
  }
}

export type RowToSeedOptions = {
  cert: CertTrack
  sourceFile: string
  sourceRepo: string
  sourceCommit: string
  /** Default when manifest does not specify status for this id. */
  defaultStatus: BankItemStatus
  /** Optional explicit DynamoDB id (currency patches). */
  bankId?: string
  /** Per-id status from validated manifest (`--status-from-manifest`). */
  manifestStatus?: Map<string, BankItemStatus>
  manifestNotes?: Map<string, string>
}

export function rowToSeedItem(
  row: BankCsvRow,
  options: RowToSeedOptions,
): { ok: true; item: IngestSeedItem } | { ok: false; reason: string } {
  const parsed = parseBankRow(row)
  if (!parsed.ok) {
    return { ok: false, reason: parsed.issues.map((x) => x.reason).join('; ') }
  }
  const question = parsed.question
  const cert = question.cert ?? options.cert
  if (!cert) return { ok: false, reason: 'missing cert' }

  const explicitId =
    (row as BankCsvRow & { bank_id?: string }).bank_id?.trim() ||
    options.bankId?.trim() ||
    ''
  const parsedId = explicitId ? parseBankId(explicitId) : null
  const resolvedCert = parsedId?.cert ?? cert
  const sourceFile = parsedId?.sourceFile ?? options.sourceFile
  const questionNumber = parsedId?.questionNumber ?? question.questionNumber
  const id = parsedId ? explicitId : bankItemId(resolvedCert, sourceFile, questionNumber)

  const status =
    options.manifestStatus?.get(id) ??
    options.defaultStatus

  const domainNumber = domainNumberFromBankRow(resolvedCert, row)

  const notes = options.manifestNotes?.get(id)

  return {
    ok: true,
    item: {
      id,
      cert: resolvedCert,
      sourceFile,
      questionNumber,
      stem: question.stem,
      optionsJson: JSON.stringify(question.options),
      correctIndexesJson: JSON.stringify(question.correctIndexes),
      multiSelect: question.multiSelect,
      explanationsJson: JSON.stringify(question.explanations),
      tagsJson: JSON.stringify(question.tags),
      status,
      domainNumber,
      sourceRepo: options.sourceRepo,
      sourceCommit: options.sourceCommit,
      notes,
    },
  }
}

export type ExistingBankSnapshot = {
  id: string
  status?: BankItemStatus
  reviewedBy?: string
  notes?: string
  currencyValidatedAt?: string
  currencyModel?: string
}

/**
 * When upserting, keep review metadata for rows that stay `valid`.
 */
export function mergeUpsertItem(
  incoming: IngestSeedItem,
  existing: ExistingBankSnapshot | undefined,
  mode: 'reset-reviews' | 'upsert',
): IngestSeedItem & {
  reviewedBy?: string
  currencyValidatedAt?: string
  currencyModel?: string
} {
  if (mode === 'reset-reviews' || !existing) {
    return incoming
  }
  const keepValid =
    existing.status === 'valid' &&
    incoming.status === 'valid' &&
    existing.status === incoming.status
  if (!keepValid) {
    return incoming
  }
  return {
    ...incoming,
    status: 'valid',
    notes: incoming.notes ?? existing.notes,
    reviewedBy: existing.reviewedBy,
    currencyValidatedAt: existing.currencyValidatedAt,
    currencyModel: existing.currencyModel,
  }
}

export function loadManifestStatusMaps(
  manifest: { items?: Array<{ id: string; status?: BankItemStatus; notes?: string }> },
): { status: Map<string, BankItemStatus>; notes: Map<string, string> } {
  const status = new Map<string, BankItemStatus>()
  const notes = new Map<string, string>()
  for (const item of manifest.items ?? []) {
    if (item.id && item.status) status.set(item.id, item.status)
    if (item.id && item.notes) notes.set(item.id, item.notes)
  }
  return { status, notes }
}