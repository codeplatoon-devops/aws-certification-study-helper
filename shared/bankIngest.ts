/**
 * Build DynamoDB BankItem payloads from contributor CSV rows.
 * Used by scripts/ingest-question-banks.ts (upstream + incoming additive upsert).
 */

import { bankSourceHash } from './bankSourceHash.ts'
import { domainNumberForItem } from './domains.ts'
import {
  bankIdForPermanentNumber,
  ensurePermanentNumber,
  lookupPermanentNumber,
  peekNextPermanentNumber,
  type PermanentNumberRegistry,
} from './permanentNumberRegistry.ts'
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
  /** Immutable display number (CLF-0001). From permanent-number-registry.json. */
  permanentNumber: number
  /** When false, upsert must not republish a hijacked bank_id onto an existing valid row. */
  allowExistingValidPreserve?: boolean
}

/** Review signals bank-review writes on a BankItem row at draw and grade time. */
export type BankReviewSignals = {
  currencyQuarantined?: boolean
  currencyRejectReason?: string
  studentReportCount?: number
  /** DynamoDB string set. DynamoDB rejects an empty set. */
  studentReporterHashes?: Set<string>
  missCount?: number
  attemptCount?: number
  wrongOptionCountsJson?: string
}

const BANK_REVIEW_SIGNAL_FIELDS = [
  'currencyQuarantined',
  'currencyRejectReason',
  'studentReportCount',
  'studentReporterHashes',
  'missCount',
  'attemptCount',
  'wrongOptionCountsJson',
] as const satisfies ReadonlyArray<keyof BankReviewSignals>

/** Fields ingest reads before it rewrites a row. Anything omitted is lost. */
export const EXISTING_BANK_PROJECTION = [
  'id',
  'permanentNumber',
  '#st',
  'reviewedBy',
  'notes',
  'currencyValidatedAt',
  'currencyModel',
  'sourceUrl',
  'createdAt',
  'domainNumber',
  'stem',
  'optionsJson',
  'correctIndexesJson',
  'explanationsJson',
  'multiSelect',
  'ingestSourceHash',
  ...BANK_REVIEW_SIGNAL_FIELDS,
].join(', ')

export type MergedIngestItem = IngestSeedItem & BankReviewSignals & {
  reviewedBy?: string
  currencyValidatedAt?: string
  currencyModel?: string
  sourceUrl?: string
  createdAt?: string
  /** bankSourceHash of the CSV row this item was last ingested from. */
  ingestSourceHash?: string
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
  const fromDir = certFromCollectDirectory(dir)
  if (fromDir) return fromDir
  const parts = dir.replace(/\\/g, '/').toLowerCase()
  if (parts.includes('/incoming/aif/') || parts.endsWith('/incoming/aif')) return 'aif'
  if (parts.includes('/incoming/clf/') || parts.endsWith('/incoming/clf')) return 'clf'
  if (fileName.toLowerCase().startsWith('aif-') || fileName.toLowerCase().includes('-aif-')) return 'aif'
  if (fileName.toLowerCase().startsWith('clf-') || fileName.toLowerCase().includes('-clf-')) return 'clf'
  return null
}

/** Cert from upstream/incoming directory path (handles `.../upstream/aif` with no trailing slash). */
export function certFromCollectDirectory(dir: string): CertTrack | null {
  const normalized = dir.replace(/\\/g, '/').toLowerCase()
  const match = normalized.match(/\/(aif|clf)(?:\/|$)/)
  return match ? (match[1] as CertTrack) : null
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

export type ManifestIngestEntry = {
  id: string
  status?: BankItemStatus
  notes?: string
  file?: string
  ingestFile?: string
}

export type ManifestIngestMaps = {
  status: Map<string, BankItemStatus>
  notes: Map<string, string>
  meta: Map<string, { file?: string; ingestFile?: string }>
}

export function loadManifestIngestMaps(manifest: {
  items?: ManifestIngestEntry[]
}): ManifestIngestMaps {
  const status = new Map<string, BankItemStatus>()
  const notes = new Map<string, string>()
  const meta = new Map<string, { file?: string; ingestFile?: string }>()
  for (const item of manifest.items ?? []) {
    if (!item.id) continue
    if (item.status) status.set(item.id, item.status)
    if (item.notes) notes.set(item.id, item.notes)
    meta.set(item.id, { file: item.file, ingestFile: item.ingestFile })
  }
  return { status, notes, meta }
}

/** @deprecated use loadManifestIngestMaps */
export function loadManifestStatusMaps(
  manifest: { items?: ManifestIngestEntry[] },
): { status: Map<string, BankItemStatus>; notes: Map<string, string> } {
  const maps = loadManifestIngestMaps(manifest)
  return { status: maps.status, notes: maps.notes }
}

/**
 * Manifest status applies only when the ingested CSV is authorized for that manifest row
 * (same `file` or explicit `ingestFile`). Prevents an unreviewed incoming row with a
 * borrowed `bank_id` from inheriting another item's `valid` status.
 */
export function manifestStatusForIngest(args: {
  cert: CertTrack
  incomingFile: string
  incomingQuestionNumber: number
  resolvedId: string
  usedBankId: boolean
  maps: Pick<ManifestIngestMaps, 'status' | 'meta'>
}): BankItemStatus | undefined {
  const naturalId = bankItemId(
    args.cert,
    args.incomingFile,
    args.incomingQuestionNumber,
  )
  const fromId = (id: string): BankItemStatus | undefined => {
    const status = args.maps.status.get(id)
    if (!status) return undefined
    const meta = args.maps.meta.get(id)
    if (!meta?.file && !meta?.ingestFile) return status
    if (meta.file === args.incomingFile || meta.ingestFile === args.incomingFile) {
      return status
    }
    return undefined
  }
  const natural = fromId(naturalId)
  if (natural) return natural
  if (args.usedBankId && args.resolvedId !== naturalId) {
    return fromId(args.resolvedId)
  }
  return undefined
}

export function manifestNotesForIngest(args: {
  cert: CertTrack
  incomingFile: string
  incomingQuestionNumber: number
  resolvedId: string
  usedBankId: boolean
  maps: Pick<ManifestIngestMaps, 'notes' | 'meta'>
}): string | undefined {
  const naturalId = bankItemId(
    args.cert,
    args.incomingFile,
    args.incomingQuestionNumber,
  )
  const fromId = (id: string): string | undefined => {
    const notes = args.maps.notes.get(id)
    if (!notes) return undefined
    const meta = args.maps.meta.get(id)
    if (!meta?.file && !meta?.ingestFile) return notes
    if (meta.file === args.incomingFile || meta.ingestFile === args.incomingFile) {
      return notes
    }
    return undefined
  }
  return (
    fromId(naturalId) ??
    (args.usedBankId && args.resolvedId !== naturalId
      ? fromId(args.resolvedId)
      : undefined)
  )
}

export type RowToSeedOptions = {
  cert: CertTrack
  sourceFile: string
  sourceRepo: string
  sourceCommit: string
  defaultStatus: BankItemStatus
  bankId?: string
  manifest?: ManifestIngestMaps
  permanentRegistry?: PermanentNumberRegistry
  /** When true, assign the next permanent number if the registry has no entry yet. */
  allocateMissingPermanent?: boolean
  /** Called when a new id is written into the in-memory registry. */
  onRegistryMutated?: () => void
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
  const usedBankId = Boolean(explicitId)
  if (usedBankId && !parseBankId(explicitId)) {
    return { ok: false, reason: `invalid bank_id: ${explicitId}` }
  }
  const parsedId = parseBankId(explicitId)
  const resolvedCert = parsedId?.cert ?? cert
  const sourceFile = parsedId?.sourceFile ?? options.sourceFile
  const questionNumber = parsedId?.questionNumber ?? question.questionNumber
  const id = parsedId ? explicitId : bankItemId(resolvedCert, sourceFile, questionNumber)

  const naturalId = bankItemId(cert, options.sourceFile, question.questionNumber)
  const status =
    (options.manifest
      ? manifestStatusForIngest({
          cert,
          incomingFile: options.sourceFile,
          incomingQuestionNumber: question.questionNumber,
          resolvedId: id,
          usedBankId,
          maps: options.manifest,
        })
      : undefined) ?? options.defaultStatus

  if (
    options.manifest &&
    usedBankId &&
    id !== naturalId &&
    status === options.defaultStatus
  ) {
    return {
      ok: false,
      reason: `bank_id ${id} is not authorized for ingest file ${options.sourceFile} in the manifest`,
    }
  }

  const allowExistingValidPreserve =
    !options.manifest || id === naturalId || status !== options.defaultStatus

  const domainNumber = domainNumberFromBankRow(resolvedCert, row)

  const notes = options.manifest
    ? manifestNotesForIngest({
        cert,
        incomingFile: options.sourceFile,
        incomingQuestionNumber: question.questionNumber,
        resolvedId: id,
        usedBankId,
        maps: options.manifest,
      })
    : undefined

  const permanentFromRow = parseOptionalPermanentNumber(row)
  const permanentFromRegistry = options.permanentRegistry
    ? lookupPermanentNumber(options.permanentRegistry, id)
    : undefined
  const willAllocate =
    permanentFromRegistry == null &&
    Boolean(options.permanentRegistry && options.allocateMissingPermanent)
  if (
    options.permanentRegistry &&
    !options.allocateMissingPermanent &&
    permanentFromRegistry == null
  ) {
    return {
      ok: false,
      reason: `bank id ${id} is not in permanent-number-registry.json (run npm run build:permanent-numbers)`,
    }
  }
  if (
    permanentFromRow != null &&
    permanentFromRegistry == null &&
    options.permanentRegistry &&
    !willAllocate
  ) {
    return {
      ok: false,
      reason: `permanent_number ${permanentFromRow} on CSV is not registered for ${id}`,
    }
  }
  let permanentNumber =
    permanentFromRegistry ??
    (willAllocate && options.permanentRegistry
      ? peekNextPermanentNumber(options.permanentRegistry, resolvedCert)
      : permanentFromRow)
  if (permanentNumber == null) {
    return {
      ok: false,
      reason: `missing permanent number for ${id} (run scripts/build-permanent-number-registry.ts)`,
    }
  }
  if (
    permanentFromRow != null &&
    permanentFromRegistry != null &&
    permanentFromRow !== permanentFromRegistry
  ) {
    return {
      ok: false,
      reason: `permanent_number ${permanentFromRow} disagrees with registry ${permanentFromRegistry} for ${id}`,
    }
  }
  if (
    permanentFromRow != null &&
    willAllocate &&
    permanentFromRow !== permanentNumber
  ) {
    return {
      ok: false,
      reason: `permanent_number ${permanentFromRow} disagrees with next registry slot ${permanentNumber} for ${id}`,
    }
  }
  if (options.permanentRegistry) {
    const owner = bankIdForPermanentNumber(
      options.permanentRegistry,
      resolvedCert,
      permanentNumber,
    )
    if (owner && owner !== id) {
      return {
        ok: false,
        reason: `permanent number ${permanentNumber} is already assigned to ${owner}`,
      }
    }
  }
  if (willAllocate && options.permanentRegistry) {
    const ensured = ensurePermanentNumber(options.permanentRegistry, id)
    permanentNumber = ensured.number
    if (ensured.newlyAllocated) options.onRegistryMutated?.()
  }

  return {
    ok: true,
    item: {
      id,
      cert: resolvedCert,
      sourceFile,
      questionNumber,
      permanentNumber,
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
      allowExistingValidPreserve,
    },
  }
}

function parseOptionalPermanentNumber(row: BankCsvRow): number | undefined {
  const raw = (row as BankCsvRow & { permanent_number?: string }).permanent_number?.trim()
  if (!raw) return undefined
  const num = Number(raw)
  if (!Number.isInteger(num) || num < 1) return undefined
  return num
}

export type ExistingBankSnapshot = BankReviewSignals & {
  id: string
  permanentNumber?: number
  status?: BankItemStatus
  reviewedBy?: string
  notes?: string
  currencyValidatedAt?: string
  currencyModel?: string
  sourceUrl?: string
  createdAt?: string
  domainNumber?: number
  stem?: string
  optionsJson?: string
  correctIndexesJson?: string
  explanationsJson?: string
  multiSelect?: boolean
  ingestSourceHash?: string
}

export function bankContentFingerprint(item: {
  stem: string
  optionsJson: string
  correctIndexesJson: string
  explanationsJson: string
}): string {
  return JSON.stringify([
    item.stem,
    item.optionsJson,
    item.correctIndexesJson,
    item.explanationsJson,
  ])
}

function contentUnchanged(
  incoming: IngestSeedItem,
  existing: ExistingBankSnapshot,
): boolean {
  if (existing.stem == null) return false
  return (
    bankContentFingerprint(incoming) ===
    bankContentFingerprint({
      stem: existing.stem,
      optionsJson: existing.optionsJson ?? '[]',
      correctIndexesJson: existing.correctIndexesJson ?? '[]',
      explanationsJson: existing.explanationsJson ?? '[]',
    })
  )
}

function hasStoredQuestion(existing: ExistingBankSnapshot): boolean {
  return existing.stem != null
}

/**
 * True when a row ingested before `ingestSourceHash` existed has been reviewed
 * and its options or key differ from the CSV. Ingest cannot tell a staff repair
 * from an edited CSV here, so the caller should leave the row alone.
 */
export function isAmbiguousReviewedRow(
  incoming: IngestSeedItem,
  existing: ExistingBankSnapshot | undefined,
): boolean {
  if (!existing || existing.ingestSourceHash || !existing.reviewedBy) return false
  if (!hasStoredQuestion(existing)) return false
  const sameStem =
    bankSourceHash({ stem: incoming.stem }) ===
    bankSourceHash({ stem: existing.stem })
  return sameStem && bankSourceHash(incoming) !== bankSourceHash(existing)
}

/** Retirement is final for ingest. Only staff in Validate bank can undo it. */
export function isRetiredRow(existing: ExistingBankSnapshot | undefined): boolean {
  return existing?.status === 'retire'
}

function copyReviewSignals(
  target: BankReviewSignals,
  existing: BankReviewSignals,
): void {
  const out = target as Record<string, unknown>
  for (const field of BANK_REVIEW_SIGNAL_FIELDS) {
    const value = existing[field]
    if (value == null) continue
    if (value instanceof Set && value.size === 0) continue
    out[field] = value
  }
}

/**
 * When upserting, keep review metadata for rows that stay `valid`. While the
 * CSV question is unchanged, also keep staff repairs, quarantine, reports, and
 * miss stats. A retired row stays retired, and a `needs_edit` row stays there
 * until its CSV content changes, so a stale manifest cannot republish either.
 */
export function mergeUpsertItem(
  incoming: IngestSeedItem,
  existing: ExistingBankSnapshot | undefined,
  mode: 'reset-reviews' | 'upsert',
): MergedIngestItem {
  const ingestSourceHash = bankSourceHash(incoming)
  if (mode === 'reset-reviews' || !existing) {
    return { ...incoming, ingestSourceHash }
  }
  let status = incoming.status
  if (
    existing.status === 'valid' &&
    status === 'pending_review' &&
    incoming.allowExistingValidPreserve !== false
  ) {
    status = 'valid'
  }
  const storedMatches =
    hasStoredQuestion(existing) &&
    bankSourceHash(existing) === ingestSourceHash
  const sourceUnchanged = existing.ingestSourceHash
    ? hasStoredQuestion(existing) && existing.ingestSourceHash === ingestSourceHash
    : storedMatches
  const keepRepair = sourceUnchanged && !storedMatches
  const sameContent = keepRepair
    ? incoming.explanationsJson === (existing.explanationsJson ?? '[]')
    : contentUnchanged(incoming, existing)
  const keptDecision =
    isRetiredRow(existing) ||
    (existing.status === 'needs_edit' &&
      status !== 'retire' &&
      hasStoredQuestion(existing) &&
      sameContent)
  if (keptDecision && existing.status) status = existing.status
  const bothValid = existing.status === 'valid' && status === 'valid'
  let permanentNumber = incoming.permanentNumber
  if (
    existing.permanentNumber != null &&
    Number.isInteger(existing.permanentNumber) &&
    existing.permanentNumber !== incoming.permanentNumber
  ) {
    permanentNumber = existing.permanentNumber
  }
  const merged: MergedIngestItem = {
    ...incoming,
    ingestSourceHash,
    status,
    permanentNumber,
    notes: keptDecision
      ? existing.notes ?? incoming.notes
      : incoming.notes ?? existing.notes,
    domainNumber:
      incoming.domainNumber ??
      (typeof existing.domainNumber === 'number' ? existing.domainNumber : null),
  }
  if (keepRepair) {
    merged.optionsJson = existing.optionsJson ?? incoming.optionsJson
    merged.correctIndexesJson =
      existing.correctIndexesJson ?? incoming.correctIndexesJson
    merged.multiSelect = existing.multiSelect ?? incoming.multiSelect
  }
  if (existing.createdAt) merged.createdAt = existing.createdAt
  if (keptDecision && existing.reviewedBy) merged.reviewedBy = existing.reviewedBy
  if (bothValid && sameContent) {
    if (existing.sourceUrl) merged.sourceUrl = existing.sourceUrl
    if (existing.reviewedBy) merged.reviewedBy = existing.reviewedBy
    if (existing.currencyValidatedAt) {
      merged.currencyValidatedAt = existing.currencyValidatedAt
    }
    if (existing.currencyModel) merged.currencyModel = existing.currencyModel
  }
  if (sourceUnchanged) copyReviewSignals(merged, existing)
  return merged
}
