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
import { claimedChooseCount, sanitizeBankText } from './questionBank.ts'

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
  notes?: string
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
  const shown = presentBankItem(
    {
      ...item,
      stem: sanitizeBankText(item.stem),
      options: item.options.map(sanitizeBankText),
      explanations: item.explanations.map(sanitizeBankText),
    },
    random,
  )
  return {
    id: shown.id,
    type: shown.multiSelect ? 'multi_select' : 'multiple_choice',
    stem: shown.stem,
    options: shown.options,
    tags: shown.tags,
    domainNumber: shown.domainNumber,
  }
}

/**
 * Remap correct answer texts onto the options the student saw.
 * Throws when any text cannot be matched — empty keys must not reach History.
 */
export function requireRemappedIndexes(
  options: string[],
  correctAnswers: string[],
): number[] {
  if (correctAnswers.length === 0) {
    throw new Error('Answer key is missing for a graded bank question.')
  }
  const indexes = indexesForAnswerTexts(options, correctAnswers)
  if (indexes.length !== correctAnswers.length) {
    throw new Error(
      'Could not map the answer key onto the options shown. Start the practice set again.',
    )
  }
  return indexes
}

export type AnswerKeyMode = 'single' | 'multi'

/**
 * Choose-N stems, and items that already store more than one key, toggle.
 * A single stored key on any other stem is replaced by the clicked choice.
 */
export function answerKeyMode(stem: string, storedKeyCount: number): AnswerKeyMode {
  if (claimedChooseCount(stem) !== null) return 'multi'
  if (storedKeyCount > 1) return 'multi'
  return 'single'
}

/** Next key after the reviewer clicks one stored choice. Out-of-range clicks keep the current key. */
export function applyAnswerSelection(
  mode: AnswerKeyMode,
  current: readonly number[],
  clicked: number,
  optionCount: number,
): number[] {
  const kept = current.filter(
    (index) => Number.isInteger(index) && index >= 0 && index < optionCount,
  )
  if (!Number.isInteger(clicked) || clicked < 0 || clicked >= optionCount) {
    return [...new Set(kept)].sort((a, b) => a - b)
  }
  if (mode === 'single') return [clicked]
  const selected = new Set(kept)
  if (selected.has(clicked)) selected.delete(clicked)
  else selected.add(clicked)
  return [...selected].sort((a, b) => a - b)
}

function chooseCountReason(claimed: number, selected: number): string {
  const noun = selected === 1 ? 'choice is' : 'choices are'
  return `stem says choose ${claimed} but ${selected} ${noun} selected`
}

export type RepairedAnswerKey =
  | { ok: true; correctIndexes: number[]; multiSelect: boolean }
  | { ok: false; reason: string }

/** A replacement choice stays a single exam option, not a paragraph. */
export const MAX_CHOICE_LENGTH = 1000

export type RepairedChoices =
  | { ok: true; options: string[]; correctIndexes: number[]; multiSelect: boolean }
  | { ok: false; reason: string }

/**
 * Replace the text of existing choices. The question keeps the same number
 * of choices, and the key indexes refer to that same list.
 */
export function repairStoredChoices(
  storedOptions: readonly string[],
  nextOptions: readonly string[],
  indexes: readonly number[],
  stem: string,
  storedKeyCount?: number,
): RepairedChoices {
  if (nextOptions.length !== storedOptions.length) {
    return { ok: false, reason: 'keep the same number of choices' }
  }
  const cleaned: string[] = []
  const seen = new Set<string>()
  for (const raw of nextOptions) {
    if (typeof raw !== 'string') {
      return { ok: false, reason: 'each choice needs text' }
    }
    const text = raw.trim()
    if (!text || text.length > MAX_CHOICE_LENGTH) {
      return {
        ok: false,
        reason: text ? 'a choice is too long' : 'each choice needs text',
      }
    }
    const key = normalizeAnswerText(text)
    if (!key) return { ok: false, reason: 'each choice needs text' }
    if (seen.has(key)) return { ok: false, reason: 'two choices say the same thing' }
    seen.add(key)
    cleaned.push(text)
  }
  const repaired = repairAnswerKey(cleaned, indexes, stem, storedKeyCount)
  if (!repaired.ok) return repaired
  return { ...repaired, options: cleaned }
}

/** Accept a reviewer key only when every index is a stored choice and Choose-N matches. */
export function repairAnswerKey(
  options: readonly string[],
  indexes: readonly number[],
  stem: string,
  storedKeyCount?: number,
): RepairedAnswerKey {
  if (options.length < 2) {
    return { ok: false, reason: 'question needs at least two choices' }
  }
  const claimed = claimedChooseCount(stem)
  if (indexes.length === 0) {
    if (claimed !== null) {
      return { ok: false, reason: chooseCountReason(claimed, 0) }
    }
    return { ok: false, reason: 'select at least one correct choice' }
  }
  const seen = new Set<number>()
  for (const index of indexes) {
    if (!Number.isInteger(index) || index < 0 || index >= options.length) {
      return { ok: false, reason: 'correct choice is not one of the stored options' }
    }
    if (seen.has(index)) {
      return { ok: false, reason: 'the same choice is selected more than once' }
    }
    seen.add(index)
  }
  if (claimed !== null && indexes.length !== claimed) {
    return { ok: false, reason: chooseCountReason(claimed, indexes.length) }
  }
  if (claimed === null && storedKeyCount === 1 && indexes.length !== 1) {
    return { ok: false, reason: 'this question keeps one correct choice' }
  }
  const correctIndexes = [...seen].sort((a, b) => a - b)
  return {
    ok: true,
    correctIndexes,
    multiSelect: correctIndexes.length > 1,
  }
}

/** An omitted note stays on the row. An empty string clears a note the reviewer erased. */
export function reviewNoteUpdate(notes: unknown): { write: boolean; notes: string } {
  if (typeof notes !== 'string') return { write: false, notes: '' }
  return { write: true, notes: notes.trim().slice(0, 500) }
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
  // Sanitize both sides so draw-time HTML cleanup cannot desync the key.
  const correctAnswers = correctAnswerTexts(item).map(sanitizeBankText)
  const expected = new Set(
    correctAnswers.map((text) => normalizeAnswerText(text)).filter(Boolean),
  )
  const selected = item.multiSelect
    ? parseMultiSelectAnswer(given)
    : given.trim()
      ? [given.trim()]
      : []
  const picked = new Set(
    selected
      .map((text) => normalizeAnswerText(sanitizeBankText(text)))
      .filter(Boolean),
  )
  const correct =
    expected.size > 0 &&
    picked.size === expected.size &&
    [...picked].every((text) => expected.has(text))
  return {
    id: item.id,
    correct,
    correctAnswers,
    explanation: sanitizeBankText(item.explanations[0] ?? ''),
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
