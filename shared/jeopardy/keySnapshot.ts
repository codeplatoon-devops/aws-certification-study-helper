import {
  bankItemSourceUrl,
  presentBankItem,
  type StoredBankItem,
  type StudentBankQuestion,
} from '../bankReview.ts'
import { sanitizeBankText } from '../questionBank.ts'
import type { RoundKeyJson } from './graderBridge.ts'

export function openRoundSnapshot(
  item: StoredBankItem,
  random: () => number = Math.random,
): { questionJson: StudentBankQuestion; keyJson: RoundKeyJson } {
  const presented = presentBankItem(
    {
      ...item,
      stem: sanitizeBankText(item.stem),
      options: item.options.map(sanitizeBankText),
      explanations: item.explanations.map(sanitizeBankText),
    },
    random,
  )
  const questionJson: StudentBankQuestion = {
    id: presented.id,
    type: presented.multiSelect ? 'multi_select' : 'multiple_choice',
    stem: presented.stem,
    options: presented.options,
    tags: presented.tags,
    domainNumber: presented.domainNumber,
  }
  const correctDisplayedIndexes = [...presented.correctIndexes].sort(
    (a, b) => a - b,
  )
  const correctAnswerTexts = correctDisplayedIndexes.map(
    (index) => presented.options[index] ?? '',
  )
  const explanation = sanitizeBankText(presented.explanations[0] ?? '')
  const sourceUrl = bankItemSourceUrl(presented)
  const keyJson: RoundKeyJson = {
    correctDisplayedIndexes,
    correctAnswerTexts,
    explanation,
    ...(sourceUrl ? { sourceUrl } : {}),
  }
  return { questionJson, keyJson }
}