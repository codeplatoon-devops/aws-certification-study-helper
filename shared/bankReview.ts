/**
 * Question-bank review rules shared by the Lambda and unit tests.
 * Students may receive only items already marked valid, and the draw
 * payload does not include the answer key. Grading uses option text.
 */
import {
  indexOfOption,
  normalizeAnswerText,
  parseMultiSelectAnswer,
} from './grading.ts'
import { createHmac, timingSafeEqual } from 'node:crypto'

export const BANK_REVIEWER_GROUP = 'bank-reviewers'

export const BANK_STATUSES = [
  'pending_review',
  'valid',
  'needs_edit',
  'retire',
] as const

export type BankStatus = (typeof BANK_STATUSES)[number]

export type BankIdentity = {
  groups?: string[] | null
  claims?: Record<string, unknown> | null
  sub?: string | null
  username?: string | null
}

export function identityGroups(identity: BankIdentity | null | undefined): string[] {
  const direct = Array.isArray(identity?.groups) ? identity.groups.map(String) : []
  const claim = identity?.claims?.['cognito:groups']
  const fromClaim = Array.isArray(claim)
    ? claim.map(String)
    : typeof claim === 'string'
      ? claim.split(',').map((part) => part.trim()).filter(Boolean)
      : []
  return [...new Set([...direct, ...fromClaim])]
}

export function isBankReviewer(identity: BankIdentity | null | undefined): boolean {
  return identityGroups(identity).includes(BANK_REVIEWER_GROUP)
}

export function reviewerId(identity: BankIdentity | null | undefined): string {
  const sub = identity?.sub?.trim()
  if (sub) return sub
  const username = identity?.username?.trim()
  if (username) return username
  return 'reviewer'
}

export function isBankStatus(value: string): value is BankStatus {
  return (BANK_STATUSES as readonly string[]).includes(value)
}

export type StoredBankItem = {
  id: string
  cert: 'clf' | 'aif'
  stem: string
  options: string[]
  correctIndexes: number[]
  multiSelect: boolean
  explanations: string[]
  tags: string[]
  domainNumber: number | null
  status: BankStatus
  sourceFile?: string
  questionNumber?: number
}

/** Fisher-Yates. Correct indexes follow the options so the key stays true. */
export function presentBankItem<T extends StoredBankItem>(
  item: T,
  random: () => number = Math.random,
): T {
  const decorated = item.options.map((text, index) => ({
    text,
    correct: item.correctIndexes.includes(index),
  }))
  for (let i = decorated.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1))
    const swap = decorated[i]
    decorated[i] = decorated[j]
    decorated[j] = swap
  }
  const options = decorated.map((row) => row.text)
  const correctIndexes = decorated.flatMap((row, index) =>
    row.correct ? [index] : [],
  )
  return { ...item, options, correctIndexes }
}

export type StudentBankQuestion = {
  id: string
  type: 'multi_select' | 'multiple_choice'
  stem: string
  options: string[]
  tags: string[]
  domainNumber: number | null
}

/** Shuffled question for a student. Answer key and explanation stay on the server. */
export function toStudentBankQuestion(
  item: StoredBankItem,
  random: () => number = Math.random,
): StudentBankQuestion {
  const shown = presentBankItem(item, random)
  return {
    id: shown.id,
    type: shown.multiSelect ? 'multi_select' : 'multiple_choice',
    stem: shown.stem,
    options: shown.options,
    tags: shown.tags,
    domainNumber: shown.domainNumber,
  }
}

export function correctAnswerTexts(item: StoredBankItem): string[] {
  return item.correctIndexes
    .filter((index) => index >= 0 && index < item.options.length)
    .map((index) => item.options[index] ?? '')
    .filter(Boolean)
}

export type BankGradeResult = {
  id: string
  correct: boolean
  correctAnswers: string[]
  explanation: string
}

/** Grade a stored item from the student's option text. Order does not matter. */
export function gradeStoredBankAnswer(
  item: StoredBankItem,
  given: string,
): BankGradeResult {
  const correctAnswers = correctAnswerTexts(item)
  const expected = new Set(correctAnswers.map((text) => normalizeAnswerText(text)))
  const selected = item.multiSelect
    ? parseMultiSelectAnswer(given)
    : given.trim()
      ? [given.trim()]
      : []
  const picked = new Set(
    selected.map((text) => normalizeAnswerText(text)).filter(Boolean),
  )
  const correct =
    expected.size > 0 &&
    picked.size === expected.size &&
    [...picked].every((text) => expected.has(text))
  return {
    id: item.id,
    correct,
    correctAnswers,
    explanation: item.explanations[0] ?? '',
  }
}

/** Map post-submit answer texts onto the options the student was shown. */
export function indexesForAnswerTexts(
  options: string[],
  answers: string[],
): number[] {
  const indexes: number[] = []
  for (const answer of answers) {
    const index = indexOfOption(options, answer)
    if (index >= 0 && !indexes.includes(index)) indexes.push(index)
  }
  return indexes
}

export type ExamPoolItem = { id: string; domainNumber: number | null }

/** Fill each domain from tagged items, then from untagged items. Untagged rows stay untagged. */
export function allocateFullExam<T extends ExamPoolItem>(
  items: T[],
  quotas: Array<{ number: number; count: number }>,
  random: () => number = Math.random,
): { picked: T[]; untagged: number; counts: Array<{ number: number; count: number }> } {
  const unused = [...items]
  const take = (pool: T[], need: number): T[] => {
    const chosen = sampleItems(pool, need, random)
    for (const item of chosen) {
      const index = unused.indexOf(item)
      if (index >= 0) unused.splice(index, 1)
    }
    return chosen
  }
  const picked: T[] = []
  const counts: Array<{ number: number; count: number }> = []
  let untagged = 0
  for (const quota of quotas) {
    const tagged = unused.filter((item) => item.domainNumber === quota.number)
    const fromTagged = take(tagged, quota.count)
    const short = quota.count - fromTagged.length
    const fromUntagged =
      short > 0 ? take(unused.filter((item) => item.domainNumber == null), short) : []
    untagged += fromUntagged.length
    picked.push(...fromTagged, ...fromUntagged)
    counts.push({ number: quota.number, count: fromTagged.length })
  }
  return { picked, untagged, counts }
}

export function sampleItems<T>(items: T[], count: number, random: () => number = Math.random): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1))
    const swap = copy[i]
    copy[i] = copy[j]
    copy[j] = swap
  }
  return copy.slice(0, Math.max(0, count))
}

/** A draw can be graded for four hours. After that the student starts a new set. */
export const DRAW_TTL_MS = 4 * 60 * 60 * 1000

type DrawClaims = { owner: string; exp: number; ids: string[] }

function signPayload(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64url')
}

/** Binds a practice draw to one signed-in student. The secret stays on the Lambda. */
export function signDrawToken(input: {
  owner: string
  ids: string[]
  now: number
  secret: string
}): string {
  const claims: DrawClaims = {
    owner: input.owner,
    exp: input.now + DRAW_TTL_MS,
    ids: [...new Set(input.ids.map((id) => id.trim()).filter(Boolean))].sort(),
  }
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
  return `${payload}.${signPayload(payload, input.secret)}`
}

export function verifyDrawToken(
  token: string,
  owner: string,
  now: number,
  secret: string,
): { ok: true; ids: string[] } | { ok: false; reason: string } {
  const [payload, sig] = token.split('.')
  if (!payload || !sig || !secret) return { ok: false, reason: 'draw token is missing' }
  const expected = signPayload(payload, secret)
  const left = Buffer.from(sig)
  const right = Buffer.from(expected)
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    return { ok: false, reason: 'draw token is not valid' }
  }
  let claims: DrawClaims
  try {
    claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as DrawClaims
  } catch {
    return { ok: false, reason: 'draw token is not valid' }
  }
  if (claims.owner !== owner) return { ok: false, reason: 'draw token is for a different student' }
  if (!Number.isFinite(claims.exp) || claims.exp < now) {
    return { ok: false, reason: 'draw token expired' }
  }
  if (!Array.isArray(claims.ids) || claims.ids.length === 0) {
    return { ok: false, reason: 'draw token has no questions' }
  }
  if (claims.ids.length > 65) {
    return { ok: false, reason: 'draw token has too many questions' }
  }
  return { ok: true, ids: claims.ids.map(String) }
}

/** Owner value Amplify writes on student rows in this app. */
export function attemptOwner(identity: {
  sub?: string | null
  username?: string | null
}): string {
  const sub = identity.sub?.trim() ?? ''
  const username = identity.username?.trim() ?? ''
  if (sub && username) return `${sub}::${username}`
  if (sub) return sub
  return ''
}
