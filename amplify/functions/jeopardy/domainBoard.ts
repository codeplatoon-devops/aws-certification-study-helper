import { CERT_DOMAINS } from '../../../shared/domains.ts'
import {
  drawableValidItems,
  type StoredBankItem,
} from '../../../shared/bankReview.ts'
import { domainAllowed, toStoredBank } from './bankHelpers.ts'
import { queryValidBankRows } from './repo.ts'
import { cellRandom } from '../../../shared/jeopardy/deckSeed.ts'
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
    if (!item || used.has(item.id)) continue
    if (drawableValidItems([item]).length === 0) continue
    const domain = item.domainNumber
    if (domain == null || !domainAllowed(session.cert, domain)) {
      counts.set('untagged', (counts.get('untagged') ?? 0) + 1)
    } else {
      counts.set(domain, (counts.get(domain) ?? 0) + 1)
    }
  }
  const domains = CERT_DOMAINS.filter((d) => d.track === session.cert)
  return domains.map((domain) => ({
    domainNumber: domain.number,
    label: domain.title,
    remaining: counts.get(domain.number) ?? 0,
  }))
}

export async function loadValidBankItems(
  session: SessionRow,
): Promise<StoredBankItem[]> {
  const rows = await queryValidBankRows(session.cert)
  return drawableValidItems(
    rows
      .map((raw) => toStoredBank(raw))
      .filter((item): item is StoredBankItem => Boolean(item)),
  )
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
  pool.sort((a, b) => a.id.localeCompare(b.id))
  return pool[Math.floor(random() * pool.length)] ?? null
}

/** Deterministic cell → bank item for mirrored tournament heats (ignores per-room used ids). */
export function pickMirroredBankForCell(
  items: StoredBankItem[],
  cert: 'clf' | 'aif',
  deckSeed: string,
  domainNumber: number | null,
  tierIndex: number,
  pointValue: number,
  usedIds: ReadonlySet<string> = new Set(),
): StoredBankItem | null {
  const pool = items.filter((item) => {
    if (domainNumber == null) {
      return (
        item.domainNumber == null || !domainAllowed(cert, item.domainNumber)
      )
    }
    return item.domainNumber === domainNumber
  })
  if (pool.length === 0) return null
  pool.sort((a, b) => a.id.localeCompare(b.id))
  const rng = cellRandom(deckSeed, domainNumber, tierIndex, pointValue)
  const start = Math.floor(rng() * pool.length)
  for (let offset = 0; offset < pool.length; offset += 1) {
    const item = pool[(start + offset) % pool.length]!
    if (!usedIds.has(item.id)) return item
  }
  return null
}

export function pickAnyUnusedBank(
  session: SessionRow,
  items: StoredBankItem[],
  random: () => number,
): StoredBankItem | null {
  const used = new Set(usedBankIds(session))
  const pool = items.filter((item) => !used.has(item.id))
  if (pool.length === 0) return null
  pool.sort((a, b) => a.id.localeCompare(b.id))
  return pool[Math.floor(random() * pool.length)] ?? null
}