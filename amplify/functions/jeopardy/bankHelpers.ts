import { domainNumberForItem } from '../../../shared/domains.ts'
import { findDomain } from '../../../shared/domains.ts'
import {
  isBankStatus,
  type StoredBankItem,
} from '../../../shared/bankReview.ts'

function asStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((item) => String(item))
  if (typeof raw !== 'string' || !raw.trim()) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.map((item) => String(item)) : []
  } catch {
    return []
  }
}

function asIndexArray(raw: unknown): number[] {
  const values = asStringArray(
    typeof raw === 'string' || Array.isArray(raw) ? raw : [],
  )
  if (Array.isArray(raw)) {
    return raw
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value >= 0)
  }
  return values
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value >= 0)
}

export function toStoredBank(row: Record<string, unknown>): StoredBankItem | null {
  const cert = row.cert === 'aif' ? 'aif' : row.cert === 'clf' ? 'clf' : null
  const stem = typeof row.stem === 'string' ? row.stem.trim() : ''
  const status = typeof row.status === 'string' ? row.status : ''
  if (!cert || !stem || !isBankStatus(status)) return null
  const options = asStringArray(row.optionsJson)
  const correctIndexes = asIndexArray(row.correctIndexesJson)
  if (options.length < 2 || correctIndexes.length < 1) return null
  let wrongOptionReasons: Record<string, string> | undefined
  if (typeof row.wrongOptionReasonsJson === 'string' && row.wrongOptionReasonsJson.trim()) {
    try {
      const parsed = JSON.parse(row.wrongOptionReasonsJson) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        wrongOptionReasons = Object.fromEntries(
          Object.entries(parsed as Record<string, unknown>).map(([k, v]) => [String(k), String(v)]),
        )
      }
    } catch {
      wrongOptionReasons = undefined
    }
  }
  return {
    id: String(row.id),
    cert,
    stem,
    options,
    correctIndexes,
    multiSelect: correctIndexes.length > 1,
    explanations: asStringArray(row.explanationsJson),
    whyCorrect:
      typeof row.whyCorrect === 'string' && row.whyCorrect.trim()
        ? row.whyCorrect.trim()
        : undefined,
    wrongOptionReasons,
    tags: asStringArray(row.tagsJson),
    domainNumber: domainNumberForItem({
      cert,
      domainNumber: row.domainNumber,
      domain: typeof row.domain === 'string' ? row.domain : null,
      tags: asStringArray(row.tagsJson),
      notes: typeof row.notes === 'string' ? row.notes : null,
    }),
    status,
    sourceFile: typeof row.sourceFile === 'string' ? row.sourceFile : undefined,
    questionNumber:
      typeof row.questionNumber === 'number' ? row.questionNumber : undefined,
    permanentNumber:
      typeof row.permanentNumber === 'number' ? row.permanentNumber : undefined,
    notes: typeof row.notes === 'string' ? row.notes : '',
    sourceUrl: typeof row.sourceUrl === 'string' ? row.sourceUrl : undefined,
    currencyValidatedAt:
      typeof row.currencyValidatedAt === 'string'
        ? row.currencyValidatedAt
        : undefined,
    currencyModel:
      typeof row.currencyModel === 'string' ? row.currencyModel : undefined,
    currencyQuarantined: row.currencyQuarantined === true,
  }
}

export function domainAllowed(
  cert: 'clf' | 'aif',
  domainNumber: number,
): boolean {
  return Boolean(findDomain(cert, domainNumber))
}

export function pickRandom<T>(items: T[], random: () => number): T | null {
  if (items.length === 0) return null
  return items[Math.floor(random() * items.length)] ?? null
}