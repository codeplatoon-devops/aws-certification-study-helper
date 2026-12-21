import { CERT_DOMAINS } from '../../../shared/domains.ts'
import type { StoredBankItem } from '../../../shared/bankReview.ts'
import { domainAllowed, toStoredBank } from './bankHelpers.ts'
import { queryValidBankRows } from './repo.ts'
import type { SessionRow } from './sessionModel.ts'
import { usedBankIds } from './sessionModel.ts'

export type DomainBoardEntry = {
  domainNumber: number | null
  label: string
  remaining: number
}

export async function buildDomainBoard(
  session: SessionRow,
): Promise<DomainBoardEntry[]> {
  const used = new Set(usedBankIds(session))
  const rows = await queryValidBankRows(session.cert)
  const counts = new Map<number | 'untagged', number>()
  for (const raw of rows) {
    const item = toStoredBank(raw)
    if (!item || item.status !== 'valid' || used.has(item.id)) continue
    const domain = item.domainNumber
    if (domain == null || !domainAllowed(session.cert, domain)) {
      counts.set('untagged', (counts.get('untagged') ?? 0) + 1)
    } else {
      counts.set(domain, (counts.get(domain) ?? 0) + 1)
    }
  }
  const domains = CERT_DOMAINS.filter((d) => d.track === session.cert)
  const entries: DomainBoardEntry[] = domains.map((domain) => ({
    domainNumber: domain.number,
    label: domain.title,
    remaining: counts.get(domain.number) ?? 0,
  }))
  entries.push({
    domainNumber: null,
    label: 'Untagged',
    remaining: counts.get('untagged') ?? 0,
  })
  return entries
}

export async function loadValidBankItems(
  session: SessionRow,
): Promise<StoredBankItem[]> {
  const rows = await queryValidBankRows(session.cert)
  return rows
    .map((raw) => toStoredBank(raw))
    .filter((item): item is StoredBankItem => Boolean(item && item.status === 'valid'))
}

export function pickBankForDomain(
  session: SessionRow,
  items: StoredBankItem[],
  domainNumber: number | null,
  random: () => number,
): StoredBankItem | null {
  const used = new Set(usedBankIds(session))
  const pool = items.filter((item) => {
    if (used.has(item.id)) return false
    if (domainNumber == null) {
      return (
        item.domainNumber == null ||
        !domainAllowed(session.cert, item.domainNumber)
      )
    }
    return item.domainNumber === domainNumber
  })
  if (pool.length === 0) return null
  return pool[Math.floor(random() * pool.length)] ?? null
}

export function pickAnyUnusedBank(
  session: SessionRow,
  items: StoredBankItem[],
  random: () => number,
): StoredBankItem | null {
  const used = new Set(usedBankIds(session))
  const pool = items.filter((item) => !used.has(item.id))
  if (pool.length === 0) return null
  return pool[Math.floor(random() * pool.length)] ?? null
}