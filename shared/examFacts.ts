/**
 * Official AWS exam facts shown to students.
 * Update URLs, titles, and lastVerified from the live AWS pages.
 * Domain titles and scored-content weights stay in domains.ts.
 * Refresh steps: docs/EXAM_FACTS.md
 */

import {
  CERT_TRACKS,
  domainsForTrack,
  FULL_EXAM_QUESTIONS,
  fullExamQuotas,
  type CertTrackId,
} from './domains.ts'

export const OFFICIAL_EXAM_HOSTS = [
  'docs.aws.amazon.com',
  'aws.amazon.com',
] as const

export type OfficialExamHost = (typeof OFFICIAL_EXAM_HOSTS)[number]

export type ExamFactSource = {
  id: string
  title: string
  url: string
  previousUrls: string[]
  lastVerified: string
}

export type OfficialExamFacts = {
  track: CertTrackId
  code: 'CLF-C02' | 'AIF-C01'
  name: string
  /** Published on the certification page as exam format. */
  totalQuestions: number
  scoredQuestions: number
  unscoredQuestions: number
  durationMinutes: number
  scaledScoreMin: number
  scaledScoreMax: number
  passingScore: number
  compensatoryScoring: true
  sourceIds: readonly string[]
}

export const EXAM_FACT_SOURCES: ExamFactSource[] = [
  {
    id: 'clf-exam-guide',
    title: 'AWS Certified Cloud Practitioner (CLF-C02) exam guide',
    url: 'https://docs.aws.amazon.com/aws-certification/latest/cloud-practitioner-02/cloud-practitioner-02.html',
    previousUrls: [],
    lastVerified: '2026-12-21',
  },
  {
    id: 'aif-exam-guide',
    title: 'AWS Certified AI Practitioner (AIF-C01) exam guide',
    url: 'https://docs.aws.amazon.com/aws-certification/latest/ai-practitioner-01/ai-practitioner-01.html',
    previousUrls: [],
    lastVerified: '2026-12-21',
  },
  {
    id: 'clf-cert-page',
    title: 'AWS Certified Cloud Practitioner',
    url: 'https://aws.amazon.com/certification/certified-cloud-practitioner/',
    previousUrls: [],
    lastVerified: '2026-12-21',
  },
  {
    id: 'aif-cert-page',
    title: 'AWS Certified AI Practitioner',
    url: 'https://aws.amazon.com/certification/certified-ai-practitioner/',
    previousUrls: [],
    lastVerified: '2026-12-21',
  },
  {
    id: 'after-testing',
    title: 'AWS Certification After Testing: exam scoring and reporting',
    url: 'https://aws.amazon.com/certification/policies/after-testing/',
    previousUrls: [],
    lastVerified: '2026-12-21',
  },
]

export const OFFICIAL_EXAM_FACTS: Record<CertTrackId, OfficialExamFacts> = {
  clf: {
    track: 'clf',
    code: 'CLF-C02',
    name: 'Cloud Practitioner',
    totalQuestions: 65,
    scoredQuestions: 50,
    unscoredQuestions: 15,
    durationMinutes: 90,
    scaledScoreMin: 100,
    scaledScoreMax: 1000,
    passingScore: 700,
    compensatoryScoring: true,
    sourceIds: ['clf-exam-guide', 'clf-cert-page', 'after-testing'],
  },
  aif: {
    track: 'aif',
    code: 'AIF-C01',
    name: 'AI Practitioner',
    totalQuestions: 65,
    scoredQuestions: 50,
    unscoredQuestions: 15,
    durationMinutes: 90,
    scaledScoreMin: 100,
    scaledScoreMax: 1000,
    passingScore: 700,
    compensatoryScoring: true,
    sourceIds: ['aif-exam-guide', 'aif-cert-page', 'after-testing'],
  },
}

export function isAllowedExamFactUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'https:') return false
    return (OFFICIAL_EXAM_HOSTS as readonly string[]).includes(parsed.hostname)
  } catch {
    return false
  }
}

export function examFactSource(id: string): ExamFactSource | undefined {
  return EXAM_FACT_SOURCES.find((source) => source.id === id)
}

export function examFactsForTrack(track: CertTrackId): OfficialExamFacts {
  return OFFICIAL_EXAM_FACTS[track]
}

export function sourcesForTrack(track: CertTrackId): ExamFactSource[] {
  return examFactsForTrack(track).sourceIds.map((id) => {
    const source = examFactSource(id)
    if (!source) {
      throw new Error(`Missing exam fact source: ${id}`)
    }
    return source
  })
}

export function lastVerifiedForTrack(track: CertTrackId): string {
  const dates = sourcesForTrack(track).map((source) => source.lastVerified)
  return dates.sort()[0] ?? ''
}

export type ExamBreakdownRow = {
  number: number
  title: string
  weight: number
  practiceCount: number
}

export function examBreakdownRows(track: CertTrackId): ExamBreakdownRow[] {
  const quotas = new Map(
    fullExamQuotas(track).map((row) => [row.number, row.count]),
  )
  return domainsForTrack(track).map((domain) => ({
    number: domain.number,
    title: domain.title,
    weight: domain.weight,
    practiceCount: quotas.get(domain.number) ?? 0,
  }))
}

export function domainWeightTotal(track: CertTrackId): number {
  return domainsForTrack(track).reduce((sum, domain) => sum + domain.weight, 0)
}

export function trackLabel(track: CertTrackId): string {
  const item = CERT_TRACKS.find((entry) => entry.id === track)
  const facts = examFactsForTrack(track)
  return item ? `${item.code} ${item.name}` : `${facts.code} ${facts.name}`
}

export { FULL_EXAM_QUESTIONS }
