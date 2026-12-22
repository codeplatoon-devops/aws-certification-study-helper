import { sanitizeBankText } from '../questionBank.ts'
import type { StoredBankItem } from '../bankReview.ts'

export type RevealExplanationBundle = {
  /** Primary rationale for correct choice(s). */
  whyCorrect: string
  /** General learning blurb when per-option text is thin. */
  learningSummary: string
  /** Per displayed option index — null when unknown / correct option. */
  optionBreakdown: (string | null)[]
}

const LETTER = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const

function letterForIndex(index: number): string {
  return LETTER[index] ?? String(index + 1)
}

/** Pull "Why A is wrong" style sections from one explanation blob. */
export function parseInlineOptionSections(
  text: string,
  optionCount: number,
): Map<number, string> {
  const out = new Map<number, string>()
  const cleaned = sanitizeBankText(text).trim()
  if (!cleaned) return out
  const patterns = [
    /(?:Why\s+)?(?:choice\s+|option\s+)?([A-H])\s*(?:is|are)\s+(?:incorrect|wrong|not correct)\s*[:.]\s*([\s\S]*?)(?=(?:Why\s+)?(?:choice\s+|option\s+)?[A-H]\s*(?:is|are)\s+(?:incorrect|wrong|not correct)|$)/gi,
    /(?:^|\n)\s*([A-H])[.)]\s*(?:incorrect|wrong)\s*[:\-—]\s*([\s\S]*?)(?=(?:^|\n)\s*[A-H][.)]\s*(?:incorrect|wrong)|$)/gim,
  ]
  for (const pattern of patterns) {
    let match: RegExpExecArray | null
    while ((match = pattern.exec(cleaned)) !== null) {
      const letter = match[1]?.toUpperCase()
      const body = match[2]?.trim()
      if (!letter || !body) continue
      const index = letter.charCodeAt(0) - 65
      if (index >= 0 && index < optionCount && !out.has(index)) {
        out.set(index, body)
      }
    }
  }
  return out
}

export function buildRevealExplanationBundle(
  item: Pick<
    StoredBankItem,
    'options' | 'correctIndexes' | 'explanations' | 'whyCorrect' | 'wrongOptionReasons'
  >,
  displayedOptions: readonly string[],
  displayedCorrectIndexes: readonly number[],
): RevealExplanationBundle {
  const optionCount = displayedOptions.length
  const correctSet = new Set(displayedCorrectIndexes)
  const structuredWhy = sanitizeBankText(item.whyCorrect ?? '').trim()
  const wrongByText = item.wrongOptionReasons ?? {}
  if (structuredWhy || Object.keys(wrongByText).length > 0) {
    const optionBreakdown: (string | null)[] = displayedOptions.map((text, index) => {
      if (correctSet.has(index)) return null
      return wrongByText[optionTextKey(text)] ?? null
    })
    const learningSummary = structuredWhy
    return {
      whyCorrect: structuredWhy,
      learningSummary,
      optionBreakdown,
    }
  }

  const explanations = item.explanations.map((row) => sanitizeBankText(row).trim()).filter(Boolean)

  const optionBreakdown: (string | null)[] = Array.from({ length: optionCount }, () => null)

  if (explanations.length === optionCount) {
    for (let index = 0; index < optionCount; index += 1) {
      const text = explanations[index] ?? ''
      if (!text) continue
      if (correctSet.has(index)) continue
      optionBreakdown[index] = text
    }
  } else if (explanations.length > 1 && explanations.length <= optionCount + 2) {
    const wrongNotes = explanations.filter((_, idx) => idx > 0)
    let wrongIdx = 0
    for (let index = 0; index < optionCount; index += 1) {
      if (correctSet.has(index)) continue
      const note = wrongNotes[wrongIdx]
      wrongIdx += 1
      if (note) optionBreakdown[index] = note
    }
  } else if (explanations.length === 1) {
    const parsed = parseInlineOptionSections(explanations[0]!, optionCount)
    for (const [index, text] of parsed) {
      if (!correctSet.has(index)) optionBreakdown[index] = text
    }
  }

  const correctTexts = displayedCorrectIndexes
    .map((index) => {
      if (explanations.length === optionCount && explanations[index]) {
        return explanations[index]!
      }
      return null
    })
    .filter(Boolean) as string[]

  const general = explanations[0] ?? ''
  const whyCorrect =
    correctTexts.join(' ') ||
    (explanations.length === 1 && !parseInlineOptionSections(general, optionCount).size
      ? general
      : '') ||
    general

  const learningSummary = explanations.length === 1 ? general : whyCorrect

  for (let index = 0; index < optionCount; index += 1) {
    if (correctSet.has(index)) continue
    if (optionBreakdown[index]) continue
    const fromGeneral = parseInlineOptionSections(general, optionCount).get(index)
    if (fromGeneral) {
      optionBreakdown[index] = fromGeneral
      continue
    }
    optionBreakdown[index] = null
  }

  return {
    whyCorrect: whyCorrect.trim(),
    learningSummary: learningSummary.trim(),
    optionBreakdown,
  }
}

export function optionChoiceLabel(index: number): string {
  return `${letterForIndex(index)}.`
}

function optionTextKey(text: string): string {
  return sanitizeBankText(text).trim().toLowerCase()
}

/**
 * Map explanations from stored option order onto presented (shuffled) indexes.
 * Lettered inline sections are parsed against the presented layout.
 */
export function buildPresentedRevealBundle(
  stored: Pick<
    StoredBankItem,
    'options' | 'correctIndexes' | 'explanations' | 'whyCorrect' | 'wrongOptionReasons'
  >,
  presentedOptions: readonly string[],
  presentedCorrectIndexes: readonly number[],
): RevealExplanationBundle {
  const storedBundle = buildRevealExplanationBundle(
    stored,
    stored.options,
    stored.correctIndexes,
  )
  const correctSet = new Set(presentedCorrectIndexes)
  const wrongByStoredText = new Map<string, string>()
  for (const [text, note] of Object.entries(stored.wrongOptionReasons ?? {})) {
    if (note) wrongByStoredText.set(optionTextKey(text), note)
  }
  for (let index = 0; index < stored.options.length; index += 1) {
    const note = storedBundle.optionBreakdown[index]
    if (note) wrongByStoredText.set(optionTextKey(stored.options[index] ?? ''), note)
  }
  const optionBreakdown: (string | null)[] = presentedOptions.map((text, index) => {
    if (correctSet.has(index)) return null
    return wrongByStoredText.get(optionTextKey(text)) ?? null
  })
  return {
    whyCorrect: storedBundle.whyCorrect,
    learningSummary: storedBundle.learningSummary,
    optionBreakdown,
  }
}