import {
  bankItemSourceUrl,
  presentBankItem,
  type StoredBankItem,
  type StudentBankQuestion,
} from '../bankReview.ts'
import { permanentLabelFromStored } from '../permanentQuestionNumber.ts'
import { sanitizeBankText } from '../questionBank.ts'
import type { RoundKeyJson } from './graderBridge.ts'
import { buildPresentedRevealBundle } from './revealExplanations.ts'

export function openRoundSnapshot(
  item: StoredBankItem,
  random: () => number = Math.random,
): { questionJson: StudentBankQuestion; keyJson: RoundKeyJson } {
  const sanitized: StoredBankItem = {
    ...item,
    stem: sanitizeBankText(item.stem),
    options: item.options.map(sanitizeBankText),
    explanations: item.explanations.map(sanitizeBankText),
  }
  const presented = presentBankItem(sanitized, random)
  const permanentLabel = permanentLabelFromStored(
    presented.cert,
    presented.permanentNumber,
  )
  const questionJson: StudentBankQuestion = {
    id: presented.id,
    type: presented.multiSelect ? 'multi_select' : 'multiple_choice',
    stem: presented.stem,
    options: presented.options,
    tags: presented.tags,
    domainNumber: presented.domainNumber,
    ...(permanentLabel ? { permanentLabel } : {}),
  }
  const correctDisplayedIndexes = [...presented.correctIndexes].sort(
    (a, b) => a - b,
  )
  const correctAnswerTexts = correctDisplayedIndexes.map(
    (index) => presented.options[index] ?? '',
  )
  const explanation = sanitizeBankText(presented.explanations[0] ?? '')
  const sourceUrl = bankItemSourceUrl(presented)
  const revealDetail = buildPresentedRevealBundle(
    sanitized,
    presented.options,
    correctDisplayedIndexes,
  )
  const keyJson: RoundKeyJson = {
    correctDisplayedIndexes,
    correctAnswerTexts,
    explanation: revealDetail.whyCorrect || explanation,
    whyCorrect: revealDetail.whyCorrect || explanation,
    learningSummary: revealDetail.learningSummary || explanation,
    optionBreakdown: revealDetail.optionBreakdown,
    ...(sourceUrl ? { sourceUrl } : {}),
  }
  return { questionJson, keyJson }
}