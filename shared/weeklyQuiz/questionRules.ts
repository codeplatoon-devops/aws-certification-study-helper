import { WEEKLY_QUIZ_OPTION_COUNT } from './constants.ts'
import type { WeeklyQuizOption, WeeklyQuizQuestion } from './types.ts'

const BANNED_OPTION = /\b(all of the above|none of the above)\b/i

export type DraftQuestionInput = {
  prompt?: unknown
  options?: unknown
  correctOptionId?: unknown
  explanations?: unknown
  sourceFile?: unknown
  sourceCommit?: unknown
  day?: unknown
  topic?: unknown
}

export function newOptionId(index: number): string {
  return `opt-${index + 1}`
}

export function validateDraftQuestion(raw: DraftQuestionInput): {
  ok: true
  question: Omit<WeeklyQuizQuestion, 'id' | 'status'>
} | { ok: false; reason: string } {
  const prompt = String(raw.prompt ?? '').trim()
  if (prompt.length < 12) return { ok: false, reason: 'prompt is too short' }
  const options = parseOptions(raw.options)
  if (!options) return { ok: false, reason: 'need four options with ids' }
  const texts = options.map((option) => option.text.toLowerCase())
  if (new Set(texts).size !== texts.length) return { ok: false, reason: 'duplicate options' }
  if (options.some((option) => BANNED_OPTION.test(option.text))) {
    return { ok: false, reason: 'banned option wording' }
  }
  const correctOptionId = String(raw.correctOptionId ?? '').trim()
  if (!options.some((option) => option.id === correctOptionId)) {
    return { ok: false, reason: 'correctOptionId does not match an option' }
  }
  const explanations = parseExplanations(raw.explanations, options, correctOptionId)
  if (!explanations) return { ok: false, reason: 'each option needs an explanation' }
  const sourceFile = String(raw.sourceFile ?? '').trim()
  if (!sourceFile) return { ok: false, reason: 'sourceFile is required' }
  const flags = qualityFlags(options, correctOptionId)
  return {
    ok: true,
    question: {
      prompt,
      options,
      correctOptionId,
      explanations,
      sourceFile,
      sourceCommit: String(raw.sourceCommit ?? '').trim(),
      day: String(raw.day ?? '').trim() || 'unknown',
      topic: String(raw.topic ?? '').trim() || 'general',
      flags,
    },
  }
}

function parseOptions(raw: unknown): WeeklyQuizOption[] | null {
  if (!Array.isArray(raw) || raw.length !== WEEKLY_QUIZ_OPTION_COUNT) return null
  const options: WeeklyQuizOption[] = []
  for (let i = 0; i < raw.length; i += 1) {
    const row = raw[i]
    if (!row || typeof row !== 'object') return null
    const record = row as Record<string, unknown>
    const text = String(record.text ?? '').trim()
    const id = String(record.id ?? newOptionId(i)).trim()
    if (!text || !id) return null
    options.push({ id, text })
  }
  return options
}

function parseExplanations(
  raw: unknown,
  options: WeeklyQuizOption[],
  correctOptionId: string,
): Record<string, string> | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const explanations: Record<string, string> = {}
  for (const option of options) {
    const text = String(record[option.id] ?? '').trim()
    if (!text) return null
    explanations[option.id] = text
  }
  if (!explanations[correctOptionId]) return null
  return explanations
}

export function qualityFlags(
  options: readonly WeeklyQuizOption[],
  correctOptionId: string,
): string[] {
  const flags: string[] = []
  const correct = options.find((option) => option.id === correctOptionId)
  if (!correct) return flags
  const others = options.filter((option) => option.id !== correctOptionId)
  const longestOther = Math.max(...others.map((option) => option.text.length), 0)
  if (correct.text.length > longestOther + 24) flags.push('correct-answer-longer')
  return flags
}

export function parseModelJson(text: string): unknown {
  const trimmed = text.trim()
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const body = fenced ? fenced[1].trim() : trimmed
  const start = body.indexOf('{')
  const end = body.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('model reply was not JSON')
  return JSON.parse(body.slice(start, end + 1)) as unknown
}
