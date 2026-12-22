import {
  gradeStoredBankAnswer,
  type StoredBankItem,
  type StudentBankQuestion,
} from '../bankReview.ts'

export type RoundKeyJson = {
  correctDisplayedIndexes: number[]
  correctAnswerTexts: string[]
  explanation: string
  sourceUrl?: string
  whyCorrect?: string
  learningSummary?: string
  /** Per displayed option index — omitted or null when unknown. */
  optionBreakdown?: (string | null)[]
}

export function parseAnswerIndexes(raw: unknown): number[] {
  let values: unknown[] = []
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = JSON.parse(raw) as unknown
    values = Array.isArray(parsed) ? parsed : []
  } else if (Array.isArray(raw)) {
    values = raw
  }
  const indexes = values
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value >= 0)
  return [...new Set(indexes)].sort((a, b) => a - b)
}

export function validateSubmittedIndexes(
  indexes: number[],
  optionCount: number,
  multiSelect: boolean,
): void {
  if (optionCount < 2) throw new Error('Invalid question options')
  for (const index of indexes) {
    if (index < 0 || index >= optionCount) {
      throw new Error('Answer index out of range')
    }
  }
  if (multiSelect) {
    if (indexes.length < 1) throw new Error('Select at least one answer')
  } else if (indexes.length !== 1) {
    throw new Error('Select exactly one answer')
  }
}

export function answerTextsFromIndexes(
  options: string[],
  indexes: number[],
): string[] {
  return indexes.map((index) => options[index] ?? '').filter(Boolean)
}

export function studentAnswerPayload(
  options: string[],
  indexes: number[],
  multiSelect: boolean,
): string {
  const texts = answerTextsFromIndexes(options, indexes)
  if (multiSelect) return JSON.stringify(texts)
  return texts[0] ?? ''
}

export function snapshotItemForGrading(
  question: StudentBankQuestion,
  key: RoundKeyJson,
  cert: 'clf' | 'aif',
  bankItemId: string,
): StoredBankItem {
  return {
    id: bankItemId,
    cert,
    stem: question.stem,
    options: question.options,
    correctIndexes: [...key.correctDisplayedIndexes],
    multiSelect: key.correctDisplayedIndexes.length > 1,
    explanations: key.explanation ? [key.explanation] : [],
    tags: question.tags ?? [],
    domainNumber: question.domainNumber,
    status: 'valid',
    sourceUrl: key.sourceUrl,
  }
}

export function gradeJeopardySubmission(
  question: StudentBankQuestion,
  key: RoundKeyJson,
  cert: 'clf' | 'aif',
  bankItemId: string,
  indexes: number[],
): { correct: boolean; pointsBasis: number } {
  const multiSelect = key.correctDisplayedIndexes.length > 1
  validateSubmittedIndexes(indexes, question.options.length, multiSelect)
  const given = studentAnswerPayload(question.options, indexes, multiSelect)
  const item = snapshotItemForGrading(question, key, cert, bankItemId)
  const graded = gradeStoredBankAnswer(item, given)
  return { correct: graded.correct, pointsBasis: key.correctDisplayedIndexes.length }
}