/**
 * Question-bank review rules shared by the Lambda and unit tests.
 * Students may receive only items already marked valid, and the draw
 * payload does not include the answer key. Grading uses option text.
 */
import { canonicalDocUrl, sourceUrlsFromNotes } from './docSnapshots.ts'
import {
  indexOfOption,
  normalizeAnswerText,
  parseMultiSelectAnswer,
} from './grading.ts'
import { isAllowedOfficialDocUrl } from './officialDocUrl.ts'
import { permanentLabelFromStored } from './permanentQuestionNumber.ts'
import { claimedChooseCount, sanitizeBankText } from './questionBank.ts'

/** Six months. Future cohorts re-check aged items on draw. */
export const CURRENCY_TTL_MS = 180 * 24 * 60 * 60 * 1000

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

export type WrongOptionReasonsMap = Record<string, string>

export type StoredBankItem = {
  id: string
  cert: 'clf' | 'aif'
  stem: string
  options: string[]
  correctIndexes: number[]
  multiSelect: boolean
  explanations: string[]
  /** Optional structured reveal rationale (preferred over legacy explanations). */
  whyCorrect?: string
  wrongOptionReasons?: WrongOptionReasonsMap
  tags: string[]
  domainNumber: number | null
  status: BankStatus
  sourceFile?: string
  questionNumber?: number
  permanentNumber?: number
  notes?: string
  sourceUrl?: string
  currencyValidatedAt?: string
  currencyModel?: string
  /** Last staff decision. A currency verdict from before it is discarded. */
  staffReviewedAt?: string
  /** True when a currency check disagreed and staff have not cleared it. */
  currencyQuarantined?: boolean
  currencyRejectReason?: string
  studentReportCount?: number
  missCount?: number
  attemptCount?: number
  wrongOptionCountsJson?: string
}

/** Official cite on the item field or mirrored in notes. */
export function bankItemSourceUrl(
  item: Pick<StoredBankItem, 'sourceUrl' | 'notes'>,
): string | undefined {
  const direct = item.sourceUrl?.trim()
  if (direct && isAllowedOfficialDocUrl(direct)) {
    return canonicalDocUrl(direct)
  }
  const fromNotes = sourceUrlsFromNotes(
    typeof item.notes === 'string' && item.notes.trim() ? [item.notes] : [],
  )[0]
  if (fromNotes && isAllowedOfficialDocUrl(fromNotes)) {
    return canonicalDocUrl(fromNotes)
  }
  return undefined
}

/** True when the item has an allowed cite and a currency pass within TTL. */
export function isCurrencyFresh(
  item: Pick<StoredBankItem, 'sourceUrl' | 'notes' | 'currencyValidatedAt'>,
  now: number = Date.now(),
): boolean {
  if (!bankItemSourceUrl(item)) return false
  const raw = item.currencyValidatedAt?.trim()
  if (!raw) return false
  const ts = Date.parse(raw)
  if (!Number.isFinite(ts)) return false
  return now - ts <= CURRENCY_TTL_MS
}

export function isCurrencyQuarantined(
  item: Pick<StoredBankItem, 'currencyQuarantined'>,
): boolean {
  return item.currencyQuarantined === true
}

/** Valid items a student may be served. Quarantined rows stay off the draw. */
export function drawableValidItems<T extends Pick<StoredBankItem, 'status' | 'currencyQuarantined'>>(
  items: readonly T[],
): T[] {
  return items.filter(
    (item) => item.status === 'valid' && !isCurrencyQuarantined(item),
  )
}

export function isStaffFlagged(
  item: Pick<StoredBankItem, 'currencyQuarantined' | 'studentReportCount'>,
): boolean {
  return isCurrencyQuarantined(item) || (item.studentReportCount ?? 0) > 0
}

export function missRateSummary(input: {
  missCount?: number
  attemptCount?: number
}): { attempts: number; misses: number; missRate: number } | null {
  const attempts = Number(input.attemptCount) || 0
  const misses = Number(input.missCount) || 0
  if (attempts <= 0) return null
  return {
    attempts,
    misses,
    missRate: Math.round((misses / attempts) * 1000) / 10,
  }
}

/** Count selected option indexes that were not part of the key. */
export function wrongOptionIndexes(
  item: Pick<StoredBankItem, 'options' | 'correctIndexes'>,
  given: string,
): number[] {
  const selected = parseMultiSelectAnswer(given)
  const texts = selected.length > 0 ? selected : given.trim() ? [given.trim()] : []
  const wrong: number[] = []
  for (const text of texts) {
    const needle = normalizeAnswerText(sanitizeBankText(text))
    const index = item.options.findIndex(
      (option) => normalizeAnswerText(sanitizeBankText(option)) === needle,
    )
    if (index >= 0 && !item.correctIndexes.includes(index)) wrong.push(index)
  }
  return wrong
}

export function bumpWrongOptionCounts(
  currentJson: string | undefined,
  indexes: readonly number[],
): string {
  let counts: Record<string, number> = {}
  if (currentJson?.trim()) {
    try {
      const parsed = JSON.parse(currentJson) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        counts = Object.fromEntries(
          Object.entries(parsed as Record<string, unknown>).map(([key, value]) => [
            key,
            Number(value) || 0,
          ]),
        )
      }
    } catch {
      counts = {}
    }
  }
  for (const index of indexes) {
    const key = String(index)
    counts[key] = (counts[key] ?? 0) + 1
  }
  return JSON.stringify(counts)
}

export function dominantWrongOption(
  countsJson: string | undefined,
): { index: number; count: number } | null {
  if (!countsJson?.trim()) return null
  try {
    const parsed = JSON.parse(countsJson) as Record<string, unknown>
    let best: { index: number; count: number } | null = null
    for (const [key, value] of Object.entries(parsed)) {
      const index = Number(key)
      const count = Number(value) || 0
      if (!Number.isInteger(index) || count <= 0) continue
      if (!best || count > best.count) best = { index, count }
    }
    return best
  } catch {
    return null
  }
}

/** Keep or add a Source: line for tutor / miss hand-offs. */
export function notesWithSource(
  notes: string | undefined,
  sourceUrl: string,
): string {
  const url = canonicalDocUrl(sourceUrl.trim())
  const base = (notes ?? '').replace(/\s*Source:\s*https:\/\/\S+/gi, '').trim()
  const next = base ? `${base} Source: ${url}` : `Source: ${url}`
  return next.slice(0, 1000)
}

/**
 * Prefer currency-fresh items, then fill from the rest. Used when
 * CURRENCY_VALIDATE is on so draws spend Bedrock only on stale rows.
 */
export function preferCurrencyFresh<T>(
  items: T[],
  need: number,
  isFresh: (item: T) => boolean,
  random: () => number = Math.random,
): T[] {
  const want = Math.max(0, need)
  if (want === 0 || items.length === 0) return []
  const fresh = items.filter(isFresh)
  const stale = items.filter((item) => !isFresh(item))
  const fromFresh = sampleItems(fresh, want, random)
  if (fromFresh.length >= want) return fromFresh
  return [
    ...fromFresh,
    ...sampleItems(stale, want - fromFresh.length, random),
  ]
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
  /** Human cite id, e.g. CLF-0042 (stable across shuffles and file moves). */
  permanentLabel?: string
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
  const permanentLabel = permanentLabelFromStored(shown.cert, shown.permanentNumber)
  return {
    id: shown.id,
    type: shown.multiSelect ? 'multi_select' : 'multiple_choice',
    stem: shown.stem,
    options: shown.options,
    tags: shown.tags,
    domainNumber: shown.domainNumber,
    ...(permanentLabel ? { permanentLabel } : {}),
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
  return { write: true, notes: notes.trim().slice(0, 1000) }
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

/** True when shown options are a permutation of the stored bank options. */
export function optionsArePermutation(
  shown: string[],
  stored: string[],
): boolean {
  if (shown.length !== stored.length || shown.length < 2) return false
  const normalize = (value: string) =>
    normalizeAnswerText(sanitizeBankText(value))
  const left = shown.map(normalize).filter(Boolean).sort()
  const right = stored.map(normalize).filter(Boolean).sort()
  if (left.length !== shown.length || right.length !== stored.length) return false
  return left.every((value, index) => value === right[index])
}

export type BoundBankSaveQuestion = {
  id: string
  type: 'multiple_choice' | 'multi_select'
  stem: string
  options: string[]
  correctIndexes: number[]
  correctIndex?: number
  correctAnswer?: string
  correctAnswers: string[]
  domainNumber: number | null
  tags?: string[]
  /** First official docs URL from bank review notes, when present. */
  sourceUrl?: string
  explanation?: string
  /** 1-based number the student saw on the exam. */
  examNumber: number
  /** Human cite id, e.g. CLF-0042. */
  permanentLabel?: string
}

/**
 * Bind client questionsJson to the draw/grade id set and stored BankItems.
 * Forces type from the server item; refuses omitted ids, retypes, or option edits.
 */
export function buildBoundBankSaveQuestions(input: {
  clientQuestions: Array<Record<string, unknown>>
  expectedIds: string[]
  itemsById: Map<
    string,
    Pick<
      StoredBankItem,
      | 'options'
      | 'multiSelect'
      | 'domainNumber'
      | 'tags'
      | 'notes'
      | 'sourceUrl'
      | 'cert'
      | 'permanentNumber'
    >
  >
  results: Array<{ id: string; correctAnswers: string[]; explanation: string }>
  domainNumberOf?: (value: unknown) => number | null
}): BoundBankSaveQuestion[] {
  const expected = [...new Set(input.expectedIds.map((id) => id.trim()).filter(Boolean))]
  if (expected.length === 0) {
    throw new Error('Draw token has no questions. Start again.')
  }
  if (input.clientQuestions.length !== expected.length) {
    throw new Error(
      'Saved question count does not match the draw token. Start again.',
    )
  }
  const byClientId = new Map<string, Record<string, unknown>>()
  for (const question of input.clientQuestions) {
    const id = String(question.id ?? '').trim()
    if (!id) {
      throw new Error('A saved question is missing its id. Start again.')
    }
    if (byClientId.has(id)) {
      throw new Error('Saved questions include a duplicate id. Start again.')
    }
    byClientId.set(id, question)
  }
  for (const id of expected) {
    if (!byClientId.has(id)) {
      throw new Error(
        'Saved questions omit an item from this practice set. Start again.',
      )
    }
  }
  if (byClientId.size !== expected.length) {
    throw new Error(
      'Saved questions include an id outside this practice set. Start again.',
    )
  }
  const resultsById = new Map(input.results.map((row) => [row.id, row]))
  const domainNumberOf =
    input.domainNumberOf ??
    ((value: unknown) => {
      const n = Number(value)
      return Number.isInteger(n) && n >= 1 && n <= 4 ? n : null
    })

  // Keep the order the student saw. The draw token sorts ids, so saving in
  // token order would scramble review numbers.
  return input.clientQuestions.map((question, index) => {
    const id = String(question.id ?? '').trim()
    const graded = resultsById.get(id)
    if (!graded) {
      throw new Error(`Missing grade for question ${id}.`)
    }
    const stored = input.itemsById.get(id)
    if (!stored) {
      throw new Error(
        'A question in this practice set is no longer available. Start again.',
      )
    }
    const options = Array.isArray(question.options)
      ? question.options.map((option) => sanitizeBankText(String(option)))
      : []
    if (!optionsArePermutation(options, stored.options)) {
      throw new Error(
        'Saved options do not match the drawn question. Start again.',
      )
    }
    const correctIndexes = requireRemappedIndexes(options, graded.correctAnswers)
    const multi = stored.multiSelect
    const tags = Array.isArray(stored.tags)
      ? stored.tags.map(String).map((tag) => tag.trim()).filter(Boolean)
      : []
    const sourceUrl = bankItemSourceUrl(stored)
    const permanentLabel = permanentLabelFromStored(
      stored.cert,
      stored.permanentNumber,
    )
    return {
      id,
      type: multi ? 'multi_select' : 'multiple_choice',
      stem: sanitizeBankText(String(question.stem ?? '')),
      options,
      correctIndexes,
      correctIndex: multi ? undefined : correctIndexes[0],
      correctAnswer: multi ? undefined : graded.correctAnswers[0],
      correctAnswers: graded.correctAnswers,
      domainNumber:
        stored.domainNumber ?? domainNumberOf(question.domainNumber),
      examNumber: index + 1,
      ...(permanentLabel ? { permanentLabel } : {}),
      ...(tags.length ? { tags } : {}),
      ...(sourceUrl ? { sourceUrl } : {}),
      explanation: graded.explanation
        ? sanitizeBankText(graded.explanation)
        : undefined,
    }
  })
}

export type ExamPoolItem = { id: string; domainNumber: number | null }

/**
 * Fill each domain from tagged items, then from untagged items. Untagged rows
 * stay untagged. `prefer` only reorders inside a pool, so domain quotas hold.
 */
export function allocateFullExam<T extends ExamPoolItem>(
  items: T[],
  quotas: Array<{ number: number; count: number }>,
  random: () => number = Math.random,
  prefer?: (item: T) => boolean,
): { picked: T[]; untagged: number; counts: Array<{ number: number; count: number }> } {
  const unused = [...items]
  const take = (pool: T[], need: number): T[] => {
    const chosen = prefer
      ? preferCurrencyFresh(pool, need, prefer, random)
      : sampleItems(pool, need, random)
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
