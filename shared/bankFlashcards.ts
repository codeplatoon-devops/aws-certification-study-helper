/**
 * Deterministic flashcard drafts from validated bank items.
 * Keys stay server-side; clients only receive front/back/topic/sourceId.
 */
import { sanitizeBankText } from './bankText.ts'
import {
  correctAnswerTexts,
  sampleItems,
  type StoredBankItem,
} from './bankReview.ts'
import { CERT_TRACKS, type CertTrackId } from './domains.ts'
import { isObjectiveCorrect } from './grading.ts'

export const BANK_FLASHCARD_MIN = 3
export const BANK_FLASHCARD_MAX = 15
export const BANK_FLASHCARD_DEFAULT = 8

export type BankFlashcardDraft = {
  front: string
  back: string
  topic: string
  sourceId: string
}

export function clampBankFlashcardCount(raw: unknown): number {
  const n = Number(raw)
  const rounded = Number.isFinite(n) ? Math.round(n) : BANK_FLASHCARD_DEFAULT
  return Math.min(
    BANK_FLASHCARD_MAX,
    Math.max(BANK_FLASHCARD_MIN, rounded || BANK_FLASHCARD_DEFAULT),
  )
}

/** Only status=valid items with a usable key become cards. */
export function isFlashcardEligibleBankItem(
  item: Pick<StoredBankItem, 'status' | 'stem' | 'options' | 'correctIndexes'>,
): boolean {
  if (item.status !== 'valid') return false
  const stem = item.stem.trim()
  if (!stem) return false
  if (item.options.length < 2) return false
  return correctAnswerTexts(item as StoredBankItem).length > 0
}

export function topicForBankFlashcard(
  item: Pick<StoredBankItem, 'cert' | 'domainNumber' | 'tags'>,
  topicHint?: string | null,
): string {
  const hint = topicHint?.trim()
  if (hint) return hint.slice(0, 120)
  const track = CERT_TRACKS.find((row) => row.id === item.cert)
  const code = track?.code ?? String(item.cert).toUpperCase()
  if (
    typeof item.domainNumber === 'number' &&
    Number.isInteger(item.domainNumber) &&
    item.domainNumber >= 1
  ) {
    return `${code} Domain ${item.domainNumber}`
  }
  const tag = item.tags.map((t) => t.trim()).find(Boolean)
  if (tag) return tag.slice(0, 120)
  return `${code} practice`
}

/**
 * Map one validated bank item to a study card.
 * Front is the stem; back is correct option text (+ first explanation when present).
 * Distractors and raw indexes are not included.
 */
export function bankItemToFlashcardDraft(
  item: StoredBankItem,
  topicHint?: string | null,
): BankFlashcardDraft | null {
  if (!isFlashcardEligibleBankItem(item)) return null
  const answers = correctAnswerTexts(item).map(sanitizeBankText).filter(Boolean)
  if (answers.length === 0) return null
  const explanation = sanitizeBankText(item.explanations[0] ?? '').trim()
  const back = explanation
    ? `${answers.join('; ')}\n\n${explanation}`
    : answers.join('; ')
  return {
    front: sanitizeBankText(item.stem).trim(),
    back: back.trim(),
    topic: topicForBankFlashcard(item, topicHint),
    sourceId: item.id,
  }
}

export function pickValidBankItemsForFlashcards(
  pool: readonly StoredBankItem[],
  opts: {
    cert: CertTrackId
    count: number
    domainNumber?: number | null
    random?: () => number
  },
): StoredBankItem[] {
  const domain =
    typeof opts.domainNumber === 'number' &&
    Number.isInteger(opts.domainNumber) &&
    opts.domainNumber >= 1
      ? opts.domainNumber
      : null
  const eligible = pool.filter(
    (item) =>
      item.cert === opts.cert &&
      isFlashcardEligibleBankItem(item) &&
      (domain == null || item.domainNumber === domain),
  )
  return sampleItems(eligible, opts.count, opts.random ?? Math.random)
}

/**
 * Like pickValidBankItemsForFlashcards, but when a domain is requested and no
 * valid item carries that domain label (the bank is not domain-tagged yet),
 * fall back to the whole track and report domainApplied=false so the caller
 * can tell the student and skip the domain topic label.
 */
export function pickBankFlashcardItems(
  pool: readonly StoredBankItem[],
  opts: {
    cert: CertTrackId
    count: number
    domainNumber?: number | null
    random?: () => number
  },
): { items: StoredBankItem[]; domainApplied: boolean } {
  const exact = pickValidBankItemsForFlashcards(pool, opts)
  const wantsDomain =
    typeof opts.domainNumber === 'number' &&
    Number.isInteger(opts.domainNumber) &&
    opts.domainNumber >= 1
  if (!wantsDomain) return { items: exact, domainApplied: false }
  if (exact.length > 0) return { items: exact, domainApplied: true }
  return {
    items: pickValidBankItemsForFlashcards(pool, { ...opts, domainNumber: null }),
    domainApplied: false,
  }
}

export function draftsFromBankItems(
  items: readonly StoredBankItem[],
  topicHint?: string | null,
): BankFlashcardDraft[] {
  const out: BankFlashcardDraft[] = []
  for (const item of items) {
    const draft = bankItemToFlashcardDraft(item, topicHint)
    if (draft) out.push(draft)
  }
  return out
}

export type GradedBankQuestion = {
  id?: string
  stem?: string
  type?: string
  options?: string[]
  correctAnswers?: string[]
  correctAnswer?: string
  correctIndex?: number
  correctIndexes?: number[]
  explanation?: string
  domainNumber?: number | null
  tags?: string[]
}

function answerTexts(question: GradedBankQuestion): string[] {
  const listed = (question.correctAnswers ?? [])
    .map((text) => sanitizeBankText(text).trim())
    .filter(Boolean)
  if (listed.length > 0) return listed
  const single = sanitizeBankText(question.correctAnswer ?? '').trim()
  if (single) return [single]
  const index = question.correctIndex
  const option =
    typeof index === 'number' && question.options
      ? sanitizeBankText(question.options[index] ?? '').trim()
      : ''
  return option ? [option] : []
}

function topicForGradedQuestion(
  question: GradedBankQuestion,
  topicHint?: string | null,
): string {
  const hint = topicHint?.trim()
  if (hint) return hint.slice(0, 120)
  if (
    typeof question.domainNumber === 'number' &&
    Number.isInteger(question.domainNumber) &&
    question.domainNumber >= 1
  ) {
    return `Domain ${question.domainNumber}`
  }
  const tag = (question.tags ?? []).map((row) => row.trim()).find(Boolean)
  return tag ? tag.slice(0, 120) : 'Verified bank'
}

/**
 * Cards from a graded verified-bank attempt. Uses the stored stem, keyed
 * option text, and explanation. Distractors are not copied onto the card.
 */
export function isVerifiedBankAttemptPayload(payload: {
  retrieval?: unknown
  questionSource?: unknown
}): boolean {
  return payload.questionSource === 'bank' || payload.retrieval === 'bank'
}

export function draftsFromGradedBankQuestions(
  questions: readonly GradedBankQuestion[],
  opts?: {
    missesOnly?: boolean
    answers?: Record<string, string>
    topicHint?: string | null
  },
): BankFlashcardDraft[] {
  const out: BankFlashcardDraft[] = []
  for (const question of questions) {
    const stem = sanitizeBankText(question.stem ?? '').trim()
    const answers = answerTexts(question)
    if (!stem || answers.length === 0) continue
    if (opts?.missesOnly) {
      const id = question.id ?? ''
      const given = opts.answers?.[id] ?? ''
      const graded = isObjectiveCorrect(given, {
        id,
        type: question.type ?? 'multiple_choice',
        options: question.options,
        correctIndex: question.correctIndex,
        correctIndexes: question.correctIndexes,
        correctAnswer: question.correctAnswer,
      })
      if (graded !== false) continue
    }
    const explanation = sanitizeBankText(question.explanation ?? '').trim()
    out.push({
      front: stem,
      back: explanation ? `${answers.join('; ')}\n\n${explanation}` : answers.join('; '),
      topic: topicForGradedQuestion(question, opts?.topicHint),
      sourceId: (question.id ?? '').trim(),
    })
  }
  return out
}
