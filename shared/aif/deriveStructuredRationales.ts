import type { ParsedBankQuestion } from '../questionBank.ts'
import {
  buildRevealExplanationBundle,
  parseInlineOptionSections,
} from '../jeopardy/revealExplanations.ts'

export type StructuredRationale = {
  whyCorrect: string
  wrongOptionReasons: Record<string, string>
}

const SERVICE_TOKEN_RE =
  /(?:Amazon|AWS)\s+[A-Za-z0-9][A-Za-z0-9\s().-]*|[A-Z][a-z]+(?:\s+[A-Z][a-z]+)*/g

function tokensForOption(optionText: string): string[] {
  const cleaned = optionText.replace(/\.$/, '').trim()
  const tokens = new Set<string>()
  for (const match of cleaned.matchAll(SERVICE_TOKEN_RE)) {
    const t = match[0]?.trim()
    if (t && t.length > 2) tokens.add(t)
  }
  const words = cleaned.split(/\s+/).filter((w) => w.length > 3)
  for (const w of words) tokens.add(w.replace(/[.,;]+$/, ''))
  return [...tokens].sort((a, b) => b.length - a.length)
}

/** Assign sentences from one explanation blob to wrong options by service-name overlap. */
export function splitBlobByWrongOptions(
  blob: string,
  wrongOptions: readonly string[],
): Map<string, string> {
  const out = new Map<string, string>()
  if (!blob.trim() || wrongOptions.length === 0) return out

  const sentences = blob
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)

  for (const option of wrongOptions) {
    const tokens = tokensForOption(option)
    let best: string | undefined
    let bestScore = 0
    for (const sentence of sentences) {
      const lower = sentence.toLowerCase()
      let score = 0
      for (const token of tokens) {
        if (lower.includes(token.toLowerCase())) score += token.length
      }
      if (score > bestScore) {
        bestScore = score
        best = sentence
      }
    }
    if (best && bestScore > 0) out.set(option, best)
  }
  return out
}

function fallbackWhyCorrect(question: ParsedBankQuestion): string {
  const correct = question.correctChoices.join(' and ')
  return `${correct} best matches the scenario described in the question.`
}

function fallbackWrongReason(optionText: string): string {
  return `${optionText.replace(/\.$/, '')} does not best match what the question asks for compared with the correct choice.`
}

/**
 * From a parsed bank row, produce Jeopardy reveal rationales keyed by exact option text.
 */
export function deriveStructuredRationales(
  question: ParsedBankQuestion,
): StructuredRationale {
  const bundle = buildRevealExplanationBundle(
    {
      options: question.options,
      correctIndexes: question.correctIndexes,
      explanations: question.explanations,
    },
    question.options,
    question.correctIndexes,
  )

  const wrongOptions = question.incorrectChoices
  const blob = question.explanations[0] ?? ''
  const byLetter = parseInlineOptionSections(blob, question.options.length)
  const byService =
    question.explanations.length === 1
      ? splitBlobByWrongOptions(blob, wrongOptions)
      : new Map<string, string>()

  const wrongOptionReasons: Record<string, string> = {}
  for (let index = 0; index < question.options.length; index += 1) {
    if (question.correctIndexes.includes(index)) continue
    const optionText = question.options[index] ?? ''
    if (!optionText) continue
    const fromBundle = bundle.optionBreakdown[index]?.trim()
    const fromLetter = byLetter.get(index)?.trim()
    const fromService = byService.get(optionText)?.trim()
    const reason =
      fromBundle ||
      fromLetter ||
      fromService ||
      fallbackWrongReason(optionText)
    wrongOptionReasons[optionText] = reason
  }

  let whyCorrect = bundle.whyCorrect.trim()
  if (!whyCorrect) {
    if (question.explanations.length > 1) {
      whyCorrect = question.correctIndexes
        .map((i) => question.explanations[i])
        .filter(Boolean)
        .join(' ')
        .trim()
    }
    if (!whyCorrect && blob) {
      const usedWrong = new Set(Object.values(wrongOptionReasons))
      const remainder = blob
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter((s) => s && ![...usedWrong].some((w) => w.includes(s) || s.includes(w)))
      whyCorrect = remainder[0]?.trim() ?? blob.trim()
    }
    if (!whyCorrect) whyCorrect = fallbackWhyCorrect(question)
  }

  return { whyCorrect, wrongOptionReasons }
}