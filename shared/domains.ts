/**
 * Public exam-guide domain titles for CLF-C02 and AIF-C01.
 * Hints are study-aid wording. They are not AWS task statements.
 * Weights are the scored-content percentages from the public exam guides.
 */

export type CertTrackId = 'clf' | 'aif'

export type CertTrack = {
  id: CertTrackId
  code: 'CLF-C02' | 'AIF-C01'
  name: string
}

export type CertDomain = {
  track: CertTrackId
  number: number
  title: string
  weight: number
  hint: string
}

export const CERT_TRACKS: CertTrack[] = [
  { id: 'clf', code: 'CLF-C02', name: 'Cloud Practitioner' },
  { id: 'aif', code: 'AIF-C01', name: 'AI Practitioner' },
]

export const CERT_DOMAINS: CertDomain[] = [
  {
    track: 'clf',
    number: 1,
    title: 'Cloud Concepts',
    weight: 24,
    hint: 'Cloud value, the AWS global infrastructure, and Well-Architected ideas.',
  },
  {
    track: 'clf',
    number: 2,
    title: 'Security and Compliance',
    weight: 30,
    hint: 'Shared responsibility, identity, and protecting accounts and data.',
  },
  {
    track: 'clf',
    number: 3,
    title: 'Cloud Technology and Services',
    weight: 34,
    hint: 'Core compute, storage, database, and networking services.',
  },
  {
    track: 'clf',
    number: 4,
    title: 'Billing, Pricing, and Support',
    weight: 12,
    hint: 'Pricing, cost tools, and support plans.',
  },
  {
    track: 'aif',
    number: 1,
    title: 'Fundamentals of AI and ML',
    weight: 20,
    hint: 'Basic AI and ML terms, use cases, and the development lifecycle.',
  },
  {
    track: 'aif',
    number: 2,
    title: 'Fundamentals of GenAI',
    weight: 24,
    hint: 'How generative models work and where they fit a problem.',
  },
  {
    track: 'aif',
    number: 3,
    title: 'Applications of Foundation Models',
    weight: 28,
    hint: 'Choosing foundation models and applying prompts or retrieval.',
  },
  {
    track: 'aif',
    number: 4,
    title: 'Guidelines for Responsible AI',
    weight: 14,
    hint: 'Fairness, transparency, and responsible use.',
  },
  {
    track: 'aif',
    number: 5,
    title: 'Security, Compliance, and Governance for AI Solutions',
    weight: 14,
    hint: 'Securing AI workloads and meeting governance expectations.',
  },
]

export const FULL_EXAM_QUESTIONS = 65

/** Largest-remainder seats so the public domain weights sum to 65. */
export function fullExamQuotas(
  track: CertTrackId,
): Array<{ number: number; count: number }> {
  const domains = domainsForTrack(track)
  const exact = domains.map((domain) => {
    const raw = (FULL_EXAM_QUESTIONS * domain.weight) / 100
    return {
      number: domain.number,
      count: Math.floor(raw),
      remainder: raw - Math.floor(raw),
    }
  })
  let left = FULL_EXAM_QUESTIONS - exact.reduce((sum, row) => sum + row.count, 0)
  const order = [...exact].sort(
    (a, b) => b.remainder - a.remainder || a.number - b.number,
  )
  for (const row of order) {
    if (left <= 0) break
    row.count += 1
    left -= 1
  }
  return exact.map(({ number, count }) => ({ number, count }))
}

export function domainsForTrack(track: CertTrackId): CertDomain[] {
  return CERT_DOMAINS.filter((domain) => domain.track === track)
}

export function findDomain(
  track: CertTrackId,
  number: number,
): CertDomain | undefined {
  return CERT_DOMAINS.find(
    (domain) => domain.track === track && domain.number === number,
  )
}

export type DomainTagSource = {
  cert?: string | null
  /** Stored integer, or a numeric string from a CSV column. */
  domainNumber?: unknown
  /** Contributor `domain` column. */
  domain?: string | null
  tags?: readonly string[] | null
  notes?: string | null
}

function certTrackOf(raw: string | null | undefined): CertTrackId | null {
  if (!raw) return null
  const value = raw.trim().toLowerCase()
  if (value === 'clf' || value === 'ccp' || value === 'clf-c02') return 'clf'
  if (value === 'aif' || value === 'aip' || value === 'aif-c01') return 'aif'
  return null
}

function domainInRange(number: number, track: CertTrackId | null): number | null {
  if (!Number.isInteger(number) || number < 1) return null
  if (track === 'clf') return number <= 4 ? number : null
  if (track === 'aif') return number <= 5 ? number : null
  return number <= 5 ? number : null
}

/**
 * An explicit domain label only: "Domain 2", "CLF-C02 Domain 4",
 * "1. Cloud Concepts", or an official domain title. Topic words are not labels.
 */
function explicitDomainLabel(
  raw: string,
  track: CertTrackId | null,
  allowBareNumber: boolean,
): number | null {
  const text = raw.trim()
  if (!text) return null
  const prefixed = text.match(
    /^(CLF(?:-C02)?|AIF(?:-C01)?)\s+Domain\s+(\d{1,2})$/i,
  )
  if (prefixed) {
    const labelTrack: CertTrackId = prefixed[1].toUpperCase().startsWith('AIF')
      ? 'aif'
      : 'clf'
    if (track && track !== labelTrack) return null
    return domainInRange(Number(prefixed[2]), track ?? labelTrack)
  }
  const plain = text.match(/^Domain\s+(\d{1,2})$/i)
  if (plain) return domainInRange(Number(plain[1]), track)
  const withTitle = text.match(/^Domain\s+(\d{1,2})\s*[:.-]\s+(.+)$/i)
  if (withTitle) {
    const number = domainInRange(Number(withTitle[1]), track)
    if (number == null) return null
    const domain = track
      ? findDomain(track, number)
      : CERT_DOMAINS.find(
          (item) =>
            item.number === number &&
            item.title.toLowerCase() === withTitle[2].trim().toLowerCase(),
        )
    if (!domain) return null
    if (domain.title.toLowerCase() !== withTitle[2].trim().toLowerCase()) return null
    return domain.number
  }
  const numbered = text.match(/^(\d{1,2})\s*[.:)]\s+(.+)$/)
  if (numbered) {
    const number = domainInRange(Number(numbered[1]), track)
    if (number == null) return null
    const domain = track ? findDomain(track, number) : undefined
    if (!domain) return null
    if (domain.title.toLowerCase() !== numbered[2].trim().toLowerCase()) return null
    return domain.number
  }
  if (allowBareNumber) {
    const bare = text.match(/^(\d{1,2})$/)
    if (bare) return domainInRange(Number(bare[1]), track)
  }
  const titles = CERT_DOMAINS.filter(
    (domain) => domain.title.toLowerCase() === text.toLowerCase(),
  )
  const titled = track ? titles.filter((domain) => domain.track === track) : titles
  return titled.length === 1 ? titled[0].number : null
}

function explicitNote(notes: string, track: CertTrackId | null): number | null {
  const trimmed = notes.trim()
  if (!trimmed || trimmed.length > 80) return null
  const direct = explicitDomainLabel(trimmed, track, false)
  if (direct != null) return direct
  const prefixed = trimmed.match(
    /^(?:domain(?:\s*number)?|exam\s+domain)\s*[:=]\s*(.+)$/i,
  )
  if (!prefixed) return null
  const rest = prefixed[1].trim()
  return (
    explicitDomainLabel(rest, track, false) ??
    explicitDomainLabel(`Domain ${rest}`, track, false)
  )
}

/**
 * Read a domain only when the item already states one.
 * Returns null for topic tags, keyword text, and long review notes.
 * Does not invent a domain from the question stem.
 */
export function domainNumberForItem(item: DomainTagSource): number | null {
  const track = certTrackOf(item.cert)
  if (item.domainNumber != null && item.domainNumber !== '') {
    const value =
      typeof item.domainNumber === 'number'
        ? item.domainNumber
        : Number(item.domainNumber)
    const direct = domainInRange(value, track)
    if (direct != null) return direct
  }
  if (item.domain) {
    const fromColumn = explicitDomainLabel(item.domain, track, true)
    if (fromColumn != null) return fromColumn
  }
  for (const tag of item.tags ?? []) {
    const fromTag = explicitDomainLabel(tag, track, false)
    if (fromTag != null) return fromTag
  }
  if (item.notes) {
    const fromNotes = explicitNote(item.notes, track)
    if (fromNotes != null) return fromNotes
  }
  return null
}

export function scopeFromDomain(domain: CertDomain): string {
  const track = CERT_TRACKS.find((item) => item.id === domain.track)
  const code = track?.code ?? domain.track.toUpperCase()
  return `${code} Domain ${domain.number}: ${domain.title} (${domain.weight}% of scored content). ${domain.hint}`
}

export function domainFromScope(scope: string): CertDomain | null {
  const match = scope.match(
    /\b(CLF(?:-C02)?|AIF(?:-C01)?)\b[\s\S]{0,40}?Domain\s+(\d{1,2})\b/i,
  )
  if (!match) return null
  const track: CertTrackId = match[1].toUpperCase().startsWith('AIF')
    ? 'aif'
    : 'clf'
  const number = Number(match[2])
  return findDomain(track, number) ?? null
}
