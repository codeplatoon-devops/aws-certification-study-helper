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
