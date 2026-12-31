import type { Schema } from '../../amplify/data/resource'
import { listAllAttempts } from '@/lib/listAll'
import {
  scoreSavedQuestions,
  shouldKeepStoredBankScore,
} from '../../shared/grading.ts'
import {
  savedExamNumber,
  savedPermanentLabel,
} from '../../shared/examReview.ts'

export type Attempt = Schema['Attempt']['type']

export type AttemptQuestion = {
  id: string
  type: string
  /** Canonical field from xAI / PracticeTestPage */
  stem: string
  options?: string[]
  /** 0-based answer-key index (attempts saved after the grading fix). */
  correctIndex?: number
  /** Every keyed option. Required for multi-select rescoring. */
  correctIndexes?: number[]
  correctAnswer?: string
  explanation?: string
  rubric?: string
  rubricPoints?: string[]
  /** Verbatim course-text span supporting the key / rubric. */
  evidenceQuote?: string
  /** Bank domain number when the item was tagged. */
  domainNumber?: number | null
  /** Free-text domain label when present (legacy / CSV). */
  domain?: string
  tags?: string[]
  /** Official AWS docs URL from the bank item notes, when attached. */
  sourceUrl?: string
  /** Bank review notes (may embed Source: URLs). Rarely stored on attempts. */
  notes?: string
  /** 1-based number the student saw on the exam. */
  examNumber?: number
  /** Permanent bank cite, e.g. CLF-0042. */
  permanentLabel?: string
}

export type AttemptGrade = {
  id: string
  score: number
  feedback: string
  pointsMet?: string[]
  pointsPartial?: string[]
  pointsMissed?: string[]
  criticalError?: boolean
}

export type AttemptPayload = {
  questions?: AttemptQuestion[]
  answers?: Record<string, string>
  grades?: AttemptGrade[]
  usedSample?: boolean
  mode?: 'practice' | 'exam' | 'scenario'
  examMode?: boolean
  timeLimitMinutes?: number
  elapsedSeconds?: number
  vignette?: string
  /** Automated course-material grounding passed before student saw scenarios. */
  verified?: boolean
  chapter?: string
  vignettes?: string[]
  verificationNotes?: string
  /** Grading pipeline version (2 = index keys + audited + rubric points). */
  gradingVersion?: number
  /** Answer-key audit summary (gradingVersion >= 2). */
  keyAudit?: { verified: number; removed: number }
  /** Signed bank draw token saved with new bank attempts so review can report. */
  drawToken?: string
}

/** Normalize older prompt/choices payloads and current stem/options. */
export function normalizeAttemptQuestions(raw: unknown): AttemptQuestion[] {
  if (!Array.isArray(raw)) return []
  const out: AttemptQuestion[] = []
  raw.forEach((item, index) => {
    if (!item || typeof item !== 'object') return
    const q = item as Record<string, unknown>
    const stem = String(q.stem ?? q.prompt ?? q.question ?? '').trim()
    if (!stem) return
    const optionsRaw = q.options ?? q.choices
    const question: AttemptQuestion = {
      id: String(q.id ?? `q-${index + 1}`),
      type: String(q.type ?? 'multiple_choice'),
      stem,
    }
    if (Array.isArray(optionsRaw)) {
      question.options = optionsRaw.map((o) => String(o))
    }
    if (Number.isInteger(q.correctIndex)) question.correctIndex = Number(q.correctIndex)
    if (Array.isArray(q.correctIndexes)) {
      question.correctIndexes = q.correctIndexes
        .map((index) => Number(index))
        .filter((index) => Number.isInteger(index) && index >= 0)
    }
    if (q.correctAnswer != null) question.correctAnswer = String(q.correctAnswer)
    if (q.explanation != null) question.explanation = String(q.explanation)
    if (q.rubric != null) question.rubric = String(q.rubric)
    if (Array.isArray(q.rubricPoints)) question.rubricPoints = q.rubricPoints.map(String)
    if (q.evidenceQuote != null) question.evidenceQuote = String(q.evidenceQuote)
    if (Number.isInteger(q.domainNumber)) question.domainNumber = Number(q.domainNumber)
    if (q.domain != null && String(q.domain).trim()) {
      question.domain = String(q.domain).trim()
    }
    if (Array.isArray(q.tags)) {
      question.tags = q.tags.map(String).map((t) => t.trim()).filter(Boolean)
    }
    if (q.sourceUrl != null && String(q.sourceUrl).trim()) {
      question.sourceUrl = String(q.sourceUrl).trim()
    }
    if (q.notes != null && String(q.notes).trim()) {
      question.notes = String(q.notes).trim()
    }
    const examNumber = savedExamNumber(q.examNumber)
    if (examNumber != null) question.examNumber = examNumber
    const permanentLabel = savedPermanentLabel(q.permanentLabel)
    if (permanentLabel) question.permanentLabel = permanentLabel
    out.push(question)
  })
  return out
}

export function parseAttemptPayload(attempt: Attempt): AttemptPayload {
  try {
    const parsed = JSON.parse(attempt.payloadJson || '{}') as AttemptPayload & {
      questions?: unknown
    }
    return {
      ...parsed,
      questions: normalizeAttemptQuestions(parsed.questions),
    }
  } catch {
    return {}
  }
}

/**
 * Re-score an attempt from its saved questions/answers with the shared,
 * strict grader. Attempts saved before the grading fix could have wrong
 * multiple-choice answers counted as correct; this corrects every view
 * (dashboard, history, weak topics, tutor) without a data migration.
 * Returns the attempt unchanged when the payload cannot be re-scored.
 *
 * Bank attempts that still have ungradable keys keep the server score from
 * submit so History does not drift from the completion screen.
 */
export function withCorrectedScore(attempt: Attempt): Attempt & {
  originalScorePercent?: number
} {
  const payload = parseAttemptPayload(attempt)
  const questions = payload.questions ?? []
  if (questions.length === 0) return attempt
  let rawQuestions: unknown = questions
  try {
    const raw = JSON.parse(attempt.payloadJson || '{}') as { questions?: unknown }
    if (Array.isArray(raw.questions)) rawQuestions = raw.questions
  } catch {
    rawQuestions = questions
  }
  const score = scoreSavedQuestions(rawQuestions, payload.answers ?? {}, payload.grades ?? [])
  if (score.objectiveTotal + score.writtenGraded === 0) return attempt
  const bankMeta = payload as AttemptPayload & { retrieval?: unknown; form?: unknown }
  if (shouldKeepStoredBankScore(score, bankMeta)) {
    return attempt
  }
  // Defense in depth: never shrink a bank denominator below the submit total.
  if (
    (bankMeta.retrieval === 'bank' ||
      bankMeta.form === 'full' ||
      bankMeta.form === 'drill') &&
    typeof attempt.mcTotal === 'number' &&
    attempt.mcTotal > 0 &&
    score.objectiveTotal < attempt.mcTotal
  ) {
    return attempt
  }
  if (
    score.overall === attempt.scorePercent &&
    score.objectiveCorrect === attempt.mcCorrect &&
    score.objectiveTotal === attempt.mcTotal
  ) {
    return attempt
  }
  return {
    ...attempt,
    scorePercent: score.overall,
    mcCorrect: score.objectiveCorrect,
    mcTotal: score.objectiveTotal,
    writtenAvgScore: score.writtenAvg ?? attempt.writtenAvgScore,
    originalScorePercent: attempt.scorePercent,
  }
}

export async function listAttempts(limit = 100): Promise<Attempt[]> {
  const data = (await listAllAttempts()).map(withCorrectedScore)
  const sorted = [...data].sort((a, b) =>
    (b.completedAt ?? '').localeCompare(a.completedAt ?? ''),
  )
  return Number.isFinite(limit) && limit > 0 ? sorted.slice(0, limit) : sorted
}

export function attemptStats(attempts: Attempt[]) {
  if (attempts.length === 0) {
    return {
      total: 0,
      averageScore: null as number | null,
      lastScore: null as number | null,
      lastAt: null as string | null,
      lastScope: null as string | null,
    }
  }
  const total = attempts.length
  const averageScore =
    Math.round(
      (attempts.reduce((sum, a) => sum + (a.scorePercent ?? 0), 0) / total) * 10,
    ) / 10
  const last = attempts[0]
  return {
    total,
    averageScore,
    lastScore: last.scorePercent ?? null,
    lastAt: last.completedAt ?? null,
    lastScope: last.scope ?? null,
  }
}
