/**
 * Client-side full-exam readiness. No new API.
 * A finished attempt counts when its payload form is "full" or it has 65 questions.
 * The estimate is the average raw percent of the latest 10 on one cert track.
 * Domain averages use only questions that already have a domain number.
 */
import { domainNumberForItem, findDomain, type CertTrackId } from './domains.ts'
import { isObjectiveCorrect } from './grading.ts'

export const READINESS_EXAM_COUNT = 10

export type ReadinessAttempt = {
  completedAt?: string | null
  questionCount?: number | null
  scorePercent?: number | null
  scope?: string | null
  payloadJson?: string | null
  topicsJson?: string | null
  questionResults?: Array<{ id?: string; correct?: boolean }>
}

export type ScoredDomainQuestion = {
  domainNumber: number | null
  correct: boolean
}

export type WeakDomain = {
  number: number
  title: string
  /** Raw percent for this domain, one decimal. */
  accuracy: number
  correct: number
  total: number
  missed: number
}

export type ReadinessSummary = {
  examCount: number
  /** Null until this track has 10 full practice exams. */
  estimate: number | null
  weakDomains: WeakDomain[]
  taggedQuestionCount: number
}

type PayloadQuestion = {
  id?: string
  type?: string
  options?: string[]
  correctIndex?: number
  correctIndexes?: number[]
  domainNumber?: unknown
  domain?: string
  tags?: string[]
  notes?: string
  correct?: boolean
}

type AttemptPayload = {
  form?: string
  retrieval?: string
  questionSource?: string
  keyAudit?: unknown
  answers?: Record<string, string>
  questions?: PayloadQuestion[]
}

export const OFFICIAL_BANK_SOURCE = 'official-bank'
export const GENERATED_ATTEMPT_SOURCE = 'generated'

/** Stored on Attempt.source so cohort reports can query instead of scanning payloadJson. */
export function attemptSource(payloadJson: string | null | undefined): string {
  return isOfficialBankAttempt({ payloadJson })
    ? OFFICIAL_BANK_SOURCE
    : GENERATED_ATTEMPT_SOURCE
}

/** Readiness and official averages use verified-bank attempts only. */
export function isOfficialBankAttempt(attempt: ReadinessAttempt): boolean {
  const payload = readPayload(attempt.payloadJson)
  if (payload.questionSource === 'generate') return false
  if (payload.questionSource === 'bank') return true
  if (payload.retrieval === 'bank') return true
  if (typeof payload.retrieval === 'string' && payload.retrieval.trim()) return false
  if (payload.keyAudit) return false
  return true
}

function readPayload(raw: string | null | undefined): AttemptPayload {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return parsed as AttemptPayload
  } catch {
    return {}
  }
}

export function scoredQuestionResults(
  payloadJson: string | null,
): Array<{ id: string; correct: boolean }> {
  const payload = readPayload(payloadJson)
  const answers = payload.answers ?? {}
  const rows: Array<{ id: string; correct: boolean }> = []
  for (const question of payload.questions ?? []) {
    const id = question.id?.trim() ?? ''
    if (!id) continue
    if (typeof question.correct === 'boolean') {
      rows.push({ id, correct: question.correct })
      continue
    }
    const graded = isObjectiveCorrect(answers[id] ?? '', {
      id,
      type: question.type ?? 'multiple_choice',
      options: question.options,
      correctIndex: question.correctIndex,
      correctIndexes: question.correctIndexes,
    })
    if (graded === null) continue
    rows.push({ id, correct: graded })
  }
  return rows
}

export function isFullExamAttempt(attempt: ReadinessAttempt): boolean {
  if (attempt.questionCount === 65) return true
  return readPayload(attempt.payloadJson).form === 'full'
}

function trackFromCertToken(value: string): CertTrackId | null {
  if (/\bAIF(?:-C01)?\b/i.test(value)) return 'aif'
  if (/\bCLF(?:-C02)?\b/i.test(value)) return 'clf'
  return null
}

function trackFromQuestionId(id: string): CertTrackId | null {
  if (id.startsWith('aif:')) return 'aif'
  if (id.startsWith('clf:')) return 'clf'
  return null
}

export function certTrackForAttempt(attempt: ReadinessAttempt): CertTrackId | null {
  const fromScope = trackFromCertToken(attempt.scope ?? '')
  if (fromScope) return fromScope
  const fromTopics = trackFromCertToken(attempt.topicsJson ?? '')
  if (fromTopics) return fromTopics
  const payload = readPayload(attempt.payloadJson)
  for (const question of payload.questions ?? []) {
    const fromId = trackFromQuestionId(question.id ?? '')
    if (fromId) return fromId
  }
  for (const result of attempt.questionResults ?? []) {
    const fromId = trackFromQuestionId(result.id ?? '')
    if (fromId) return fromId
  }
  return null
}

function percent(value: number): number {
  return Math.round(value * 1000) / 10
}

/**
 * Domains below the student's overall accuracy, most missed first.
 * Equal miss counts break by lower accuracy, then by domain number.
 * Untagged questions stay in the overall rate and out of every domain rate.
 */
export function weakDomains(
  questions: ScoredDomainQuestion[],
  track: CertTrackId,
): WeakDomain[] {
  let correct = 0
  const byDomain = new Map<number, { correct: number; total: number }>()
  for (const question of questions) {
    if (question.correct) correct += 1
    const number = question.domainNumber
    if (number == null || !findDomain(track, number)) continue
    const row = byDomain.get(number) ?? { correct: 0, total: 0 }
    row.total += 1
    if (question.correct) row.correct += 1
    byDomain.set(number, row)
  }
  const overall = questions.length === 0 ? 0 : correct / questions.length
  const weak: WeakDomain[] = []
  for (const [number, row] of byDomain) {
    const accuracy = row.correct / row.total
    if (accuracy >= overall) continue
    const domain = findDomain(track, number)
    weak.push({
      number,
      title: domain?.title ?? `Domain ${number}`,
      accuracy: percent(accuracy),
      correct: row.correct,
      total: row.total,
      missed: row.total - row.correct,
    })
  }
  weak.sort(
    (a, b) => b.missed - a.missed || a.accuracy - b.accuracy || a.number - b.number,
  )
  return weak
}

function scoredQuestions(
  attempt: ReadinessAttempt,
  track: CertTrackId,
): ScoredDomainQuestion[] {
  const payload = readPayload(attempt.payloadJson)
  const answers = payload.answers ?? {}
  const scored: ScoredDomainQuestion[] = []
  for (const question of payload.questions ?? []) {
    const domainNumber = domainNumberForItem({
      cert: track,
      domainNumber: question.domainNumber,
      domain: question.domain,
      tags: question.tags,
      notes: question.notes,
    })
    if (typeof question.correct === 'boolean') {
      scored.push({ domainNumber, correct: question.correct })
      continue
    }
    const id = question.id ?? ''
    const graded = isObjectiveCorrect(answers[id] ?? '', {
      id,
      type: question.type ?? 'multiple_choice',
      options: question.options,
      correctIndex: question.correctIndex,
      correctIndexes: question.correctIndexes,
    })
    if (graded === null) continue
    scored.push({ domainNumber, correct: graded })
  }
  return scored
}

export function readinessSummary(
  attempts: ReadinessAttempt[],
  track: CertTrackId,
): ReadinessSummary {
  const exams = attempts
    .filter(isOfficialBankAttempt)
    .filter(
      (attempt) =>
        certTrackForAttempt(attempt) === track && isFullExamAttempt(attempt),
    )
    .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
  const questions = exams.flatMap((attempt) => scoredQuestions(attempt, track))
  const taggedQuestionCount = questions.filter(
    (question) => question.domainNumber != null && findDomain(track, question.domainNumber),
  ).length
  if (exams.length < READINESS_EXAM_COUNT) {
    return {
      examCount: exams.length,
      estimate: null,
      weakDomains: weakDomains(questions, track),
      taggedQuestionCount,
    }
  }
  const latest = exams.slice(0, READINESS_EXAM_COUNT)
  const average =
    latest.reduce((sum, attempt) => {
      const score = attempt.scorePercent
      return sum + (typeof score === 'number' && Number.isFinite(score) ? score : 0)
    }, 0) / READINESS_EXAM_COUNT
  return {
    examCount: exams.length,
    estimate: Math.round(average * 10) / 10,
    weakDomains: weakDomains(questions, track),
    taggedQuestionCount,
  }
}
