/**
 * Cohort progress aggregates for TAs and instructors.
 * Callers pass score facts only. Question text and tutor notes never enter this module.
 */

import { identityGroups, type BankIdentity } from './bankReview.ts'
import { CERT_DOMAINS, CERT_TRACKS, domainFromScope, type CertDomain } from './domains.ts'

export const COHORT_REPORTS_GROUP = 'cohort-reports'

export const SUPPORT_SCORE = 70
export const INACTIVE_MS = 14 * 24 * 60 * 60 * 1000
const WEEK_MS = 7 * 24 * 60 * 60 * 1000
const RECENT_SCORE_LIMIT = 12
const WEEK_COUNT = 8

export function isCohortReporter(identity: BankIdentity | null | undefined): boolean {
  return identityGroups(identity).includes(COHORT_REPORTS_GROUP)
}

export type AttemptFact = {
  owner: string
  scorePercent: number
  scope: string
  topicsJson: string | null
  completedAt: string
}

export type ProfileFact = {
  owner: string
  preferredName: string
  updatedAt: string
}

export type DomainAverage = {
  key: string
  label: string
  shortLabel: string
  attempts: number
  avgScore: number
}

export type SupportReason = 'low_score' | 'inactive' | 'both'

export type ScorePoint = {
  completedAt: string
  score: number
}

export type StudentReport = {
  ownerKey: string
  displayName: string
  attemptCount: number
  avgScore: number | null
  latestScore: number | null
  lastActivity: string | null
  weakestDomain: string | null
  needsSupport: boolean
  supportReason: SupportReason | null
  recentScores: ScorePoint[]
  domainAverages: DomainAverage[]
}

export type WeekPoint = {
  weekStart: string
  label: string
  attempts: number
  avgScore: number | null
}

export type ScoreBand = {
  id: 'under60' | 'mid' | 'high' | 'none'
  label: string
  count: number
}

export type CohortReport = {
  generatedAt: string
  studentCount: number
  studentsWithAttempts: number
  cohortAvgScore: number | null
  scoreTrend: number | null
  attemptsLast7Days: number
  attemptTrend: number | null
  needsSupportCount: number
  weeklySeries: WeekPoint[]
  scoreBands: ScoreBand[]
  domainAverages: DomainAverage[]
  students: StudentReport[]
}

const STUDENT_KEYS = [
  'ownerKey',
  'displayName',
  'attemptCount',
  'avgScore',
  'latestScore',
  'lastActivity',
  'weakestDomain',
  'needsSupport',
  'supportReason',
  'recentScores',
  'domainAverages',
] as const

export function studentReportKeys(): readonly string[] {
  return STUDENT_KEYS
}

export function projectAttemptRow(row: Record<string, unknown>): AttemptFact | null {
  const owner = typeof row.owner === 'string' ? row.owner.trim() : ''
  const completedAt = typeof row.completedAt === 'string' ? row.completedAt : ''
  const score = typeof row.scorePercent === 'number' ? row.scorePercent : Number(row.scorePercent)
  if (!owner || !completedAt || Number.isNaN(Date.parse(completedAt)) || !Number.isFinite(score)) {
    return null
  }
  return {
    owner,
    scorePercent: score,
    scope: typeof row.scope === 'string' ? row.scope : '',
    topicsJson: typeof row.topicsJson === 'string' ? row.topicsJson : null,
    completedAt,
  }
}

export function projectProfileRow(row: Record<string, unknown>): ProfileFact | null {
  const owner = typeof row.owner === 'string' ? row.owner.trim() : ''
  if (!owner) return null
  const preferredName = typeof row.preferredName === 'string' ? row.preferredName : ''
  const updatedAt = typeof row.updatedAt === 'string' ? row.updatedAt : ''
  return { owner, preferredName, updatedAt }
}

/**
 * Foxtrot students sign in with an email Identity Center username.
 * Instructor, TA, and blank directory names do not contain @, so their
 * practice rows stay off the cohort averages.
 */
export function isCohortStudentOwner(owner: string): boolean {
  const raw = (owner.includes('::') ? (owner.split('::').pop() ?? owner) : owner).trim()
  if (!raw) return false
  const separator = raw.indexOf('_')
  const username = (separator >= 0 ? raw.slice(separator + 1) : raw).trim()
  return username.includes('@')
}

export function studentOnlyFacts(
  attempts: AttemptFact[],
  profiles: ProfileFact[],
): { attempts: AttemptFact[]; profiles: ProfileFact[] } {
  return {
    attempts: attempts.filter((attempt) => isCohortStudentOwner(attempt.owner)),
    profiles: profiles.filter((profile) => isCohortStudentOwner(profile.owner)),
  }
}

function usableDisplayName(value: string | null | undefined): string {
  const name = (value ?? '').trim().replace(/\s+/g, ' ')
  if (!name || name.includes('@')) return ''
  return name.slice(0, 80)
}

function nameFromEmailOwner(owner: string): string {
  const raw = (owner.includes('::') ? (owner.split('::').pop() ?? owner) : owner).trim()
  const separator = raw.indexOf('_')
  const username = (separator >= 0 ? raw.slice(separator + 1) : raw).trim()
  if (!username.includes('@')) return ''
  const local = username.split('@')[0] ?? ''
  const words = local
    .split(/[._-]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
  return words.join(' ').slice(0, 80)
}

export function displayNameFor(
  owner: string,
  preferredName: string | null | undefined,
  directoryName?: string | null,
): string {
  const preferred = usableDisplayName(preferredName)
  if (preferred) return preferred
  const directory = usableDisplayName(directoryName)
  if (directory) return directory
  const fromEmail = nameFromEmailOwner(owner)
  if (fromEmail) return fromEmail
  const id = owner.includes('::') ? (owner.split('::').pop() ?? owner) : owner
  const suffix = id.slice(-4) || 'user'
  return `Student ${suffix}`
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null
  const total = values.reduce((sum, value) => sum + value, 0)
  return round1(total / values.length)
}

function domainKey(domain: CertDomain): string {
  return `${domain.track}:${domain.number}`
}

function domainLabel(domain: CertDomain): string {
  const track = CERT_TRACKS.find((item) => item.id === domain.track)
  return `${track?.code ?? domain.track} · ${domain.number}. ${domain.title}`
}

function domainShort(domain: CertDomain): string {
  const track = CERT_TRACKS.find((item) => item.id === domain.track)
  const code = track?.code.startsWith('AIF') ? 'AIF' : 'CLF'
  return `${code} ${domain.number}`
}

function parseTopics(topicsJson: string | null): string[] {
  if (!topicsJson) return []
  try {
    const parsed = JSON.parse(topicsJson) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.map((item) => String(item))
  } catch {
    return []
  }
}

function domainFromTopic(topic: string): CertDomain | null {
  const match = topic.match(/^Domain\s+(\d+)\s*:\s*(.+)$/i)
  if (match) {
    const number = Number(match[1])
    const title = match[2].trim().toLowerCase()
    const found = CERT_DOMAINS.find(
      (domain) => domain.number === number && domain.title.toLowerCase() === title,
    )
    if (found) return found
  }
  const lowered = topic.toLowerCase()
  return (
    CERT_DOMAINS.find((domain) => lowered.includes(domain.title.toLowerCase())) ?? null
  )
}

function domainsForAttempt(attempt: AttemptFact): CertDomain[] {
  const seen = new Set<string>()
  const domains: CertDomain[] = []
  const add = (domain: CertDomain | null) => {
    if (!domain) return
    const key = domainKey(domain)
    if (seen.has(key)) return
    seen.add(key)
    domains.push(domain)
  }
  add(domainFromScope(attempt.scope))
  for (const topic of parseTopics(attempt.topicsJson)) add(domainFromTopic(topic))
  return domains
}

type DomainBucket = { sum: number; attempts: number }

function addDomainScore(buckets: Map<string, DomainBucket>, attempt: AttemptFact) {
  for (const domain of domainsForAttempt(attempt)) {
    const key = domainKey(domain)
    const bucket = buckets.get(key) ?? { sum: 0, attempts: 0 }
    bucket.sum += attempt.scorePercent
    bucket.attempts += 1
    buckets.set(key, bucket)
  }
}

function averagesFrom(buckets: Map<string, DomainBucket>): DomainAverage[] {
  const rows: DomainAverage[] = []
  for (const domain of CERT_DOMAINS) {
    const bucket = buckets.get(domainKey(domain))
    if (!bucket || bucket.attempts === 0) continue
    rows.push({
      key: domainKey(domain),
      label: domainLabel(domain),
      shortLabel: domainShort(domain),
      attempts: bucket.attempts,
      avgScore: round1(bucket.sum / bucket.attempts),
    })
  }
  return rows
}

function weakestDomain(rows: DomainAverage[]): string | null {
  if (rows.length === 0) return null
  const sorted = [...rows].sort((a, b) => {
    if (a.avgScore !== b.avgScore) return a.avgScore - b.avgScore
    if (a.attempts !== b.attempts) return b.attempts - a.attempts
    return a.label.localeCompare(b.label)
  })
  return sorted[0]?.label ?? null
}

function supportFor(
  avgScore: number | null,
  lastActivity: string | null,
  nowMs: number,
): { needsSupport: boolean; supportReason: SupportReason | null } {
  const low = avgScore != null && avgScore < SUPPORT_SCORE
  const lastMs = lastActivity ? Date.parse(lastActivity) : Number.NaN
  const inactive = !lastActivity || Number.isNaN(lastMs) || nowMs - lastMs > INACTIVE_MS
  if (low && inactive) return { needsSupport: true, supportReason: 'both' }
  if (low) return { needsSupport: true, supportReason: 'low_score' }
  if (inactive) return { needsSupport: true, supportReason: 'inactive' }
  return { needsSupport: false, supportReason: null }
}

function utcMonday(date: Date): Date {
  const monday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
  const day = monday.getUTCDay()
  const delta = day === 0 ? 6 : day - 1
  monday.setUTCDate(monday.getUTCDate() - delta)
  return monday
}

function weekLabel(weekStart: Date): string {
  return weekStart.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
}

function inWindow(completedAt: string, startMs: number, endMs: number): boolean {
  const at = Date.parse(completedAt)
  return !Number.isNaN(at) && at >= startMs && at < endMs
}

export function usernameFromOwner(owner: string): string {
  const raw = (owner.includes('::') ? (owner.split('::').pop() ?? owner) : owner).trim()
  const separator = raw.indexOf('_')
  return (separator >= 0 ? raw.slice(separator + 1) : raw).trim()
}

export function buildCohortReport(
  attempts: AttemptFact[],
  profiles: ProfileFact[],
  now: Date = new Date(),
  directoryNames: Record<string, string> = {},
): CohortReport {
  const byOwner = new Map<string, AttemptFact[]>()
  for (const attempt of attempts) {
    const list = byOwner.get(attempt.owner) ?? []
    list.push(attempt)
    byOwner.set(attempt.owner, list)
  }

  const names = new Map<string, { name: string; updatedAt: string }>()
  for (const profile of profiles) {
    const current = names.get(profile.owner)
    if (!current || profile.updatedAt > current.updatedAt) {
      names.set(profile.owner, {
        name: profile.preferredName,
        updatedAt: profile.updatedAt,
      })
    }
  }

  const owners = new Set<string>([...byOwner.keys(), ...names.keys()])
  const nowMs = now.getTime()
  const students: StudentReport[] = []

  for (const owner of owners) {
    const rows = [...(byOwner.get(owner) ?? [])].sort((a, b) =>
      a.completedAt.localeCompare(b.completedAt),
    )
    const scores = rows.map((row) => row.scorePercent)
    const latest = rows.at(-1) ?? null
    const buckets = new Map<string, DomainBucket>()
    for (const row of rows) addDomainScore(buckets, row)
    const domainAverages = averagesFrom(buckets)
    const avgScore = mean(scores)
    const lastActivity = latest?.completedAt ?? null
    const support = supportFor(avgScore, lastActivity, nowMs)
    students.push({
      ownerKey: owner,
      displayName: displayNameFor(
        owner,
        names.get(owner)?.name,
        directoryNames[usernameFromOwner(owner).toLowerCase()],
      ),
      attemptCount: rows.length,
      avgScore,
      latestScore: latest ? round1(latest.scorePercent) : null,
      lastActivity,
      weakestDomain: weakestDomain(domainAverages),
      needsSupport: support.needsSupport,
      supportReason: support.supportReason,
      recentScores: rows.slice(-RECENT_SCORE_LIMIT).map((row) => ({
        completedAt: row.completedAt,
        score: round1(row.scorePercent),
      })),
      domainAverages,
    })
  }

  students.sort((a, b) => {
    if (a.needsSupport !== b.needsSupport) return a.needsSupport ? -1 : 1
    return a.displayName.localeCompare(b.displayName)
  })

  const cohortBuckets = new Map<string, DomainBucket>()
  for (const attempt of attempts) addDomainScore(cohortBuckets, attempt)

  const recentStart = nowMs - WEEK_MS
  const priorStart = nowMs - 2 * WEEK_MS
  const recentScores: number[] = []
  const priorScores: number[] = []
  for (const attempt of attempts) {
    if (inWindow(attempt.completedAt, recentStart, nowMs + 1)) {
      recentScores.push(attempt.scorePercent)
    } else if (inWindow(attempt.completedAt, priorStart, recentStart)) {
      priorScores.push(attempt.scorePercent)
    }
  }
  const recentAvg = mean(recentScores)
  const priorAvg = mean(priorScores)
  const scoreTrend =
    recentAvg != null && priorAvg != null ? round1(recentAvg - priorAvg) : null
  const attemptTrend =
    recentScores.length === 0 && priorScores.length === 0
      ? null
      : recentScores.length - priorScores.length

  const currentWeek = utcMonday(now)
  const weeklySeries: WeekPoint[] = []
  for (let index = WEEK_COUNT - 1; index >= 0; index -= 1) {
    const weekStart = new Date(currentWeek)
    weekStart.setUTCDate(weekStart.getUTCDate() - index * 7)
    const startMs = weekStart.getTime()
    const endMs = startMs + WEEK_MS
    const weekScores = attempts
      .filter((attempt) => inWindow(attempt.completedAt, startMs, endMs))
      .map((attempt) => attempt.scorePercent)
    weeklySeries.push({
      weekStart: weekStart.toISOString().slice(0, 10),
      label: weekLabel(weekStart),
      attempts: weekScores.length,
      avgScore: mean(weekScores),
    })
  }

  const scoreBands: ScoreBand[] = [
    { id: 'under60', label: 'Under 60', count: 0 },
    { id: 'mid', label: '60 to 79', count: 0 },
    { id: 'high', label: '80 to 100', count: 0 },
    { id: 'none', label: 'No attempts', count: 0 },
  ]
  for (const student of students) {
    if (student.avgScore == null) {
      scoreBands[3].count += 1
    } else if (student.avgScore < 60) {
      scoreBands[0].count += 1
    } else if (student.avgScore < 80) {
      scoreBands[1].count += 1
    } else {
      scoreBands[2].count += 1
    }
  }

  const studentAverages = students
    .map((student) => student.avgScore)
    .filter((score): score is number => score != null)

  return {
    generatedAt: now.toISOString(),
    studentCount: students.length,
    studentsWithAttempts: students.filter((student) => student.attemptCount > 0).length,
    cohortAvgScore: mean(studentAverages),
    scoreTrend,
    attemptsLast7Days: recentScores.length,
    attemptTrend,
    needsSupportCount: students.filter((student) => student.needsSupport).length,
    weeklySeries,
    scoreBands,
    domainAverages: averagesFrom(cohortBuckets),
    students,
  }
}
