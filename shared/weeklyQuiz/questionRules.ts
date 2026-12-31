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
  kind?: unknown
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
  const flags = qualityFlags(options, correctOptionId, prompt)
  const kind = String(raw.kind ?? '').trim().toLowerCase()
  if (kind === 'recall' || kind === 'simple-recall' || looksLikeSimpleRecall(prompt)) {
    flags.push('simple-recall')
  }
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

/** A correct option this many characters past the longest wrong one stands out. */
const LONGER_BY_CHARS = 24

export function qualityFlags(
  options: readonly WeeklyQuizOption[],
  correctOptionId: string,
  prompt = '',
): string[] {
  const flags: string[] = []
  const correct = options.find((option) => option.id === correctOptionId)
  if (!correct) return flags
  const others = options.filter((option) => option.id !== correctOptionId)
  const longestOther = Math.max(...others.map((option) => option.text.length), 0)
  if (correct.text.length > longestOther + LONGER_BY_CHARS) flags.push('correct-answer-longer')
  // A stem that prints the correct option and no other option gives the answer away.
  const stem = exactTokens(prompt)
  if (printedIn(correct.text, stem) && !others.some((option) => printedIn(option.text, stem))) {
    flags.push('answer-in-stem')
  }
  return flags
}

/** Words and punctuation marks in order. Spacing, case, and quotation marks are dropped. */
function exactTokens(text: string): string[] {
  return text.toLowerCase().replace(/[`'"]/g, ' ').match(/[a-z0-9_]+|[^\sa-z0-9_]/g) ?? []
}

/** True when the stem has the option's words and punctuation in the same order. */
function printedIn(option: string, stem: readonly string[]): boolean {
  const tokens = exactTokens(option)
  if (tokens.at(-1) === '.') tokens.pop()
  if (tokens.length === 0) return false
  for (let at = 0; at + tokens.length <= stem.length; at += 1) {
    if (tokens.every((token, offset) => stem[at + offset] === token)) return true
  }
  return false
}

/**
 * Why the correct option can be picked by its shape alone, or null.
 * Generation drops these drafts. Staff edits are not blocked by it.
 */
export function optionShapeProblem(
  options: readonly WeeklyQuizOption[],
  correctOptionId: string,
): string | null {
  const correct = options.find((option) => option.id === correctOptionId)
  if (!correct) return null
  const others = options.filter((option) => option.id !== correctOptionId)
  const spansLines = (text: string) => text.includes('\n')
  if (spansLines(correct.text) && !others.some((option) => spansLines(option.text))) {
    return 'correct answer is the only multi-line option'
  }
  const longestOther = Math.max(...others.map((option) => option.text.length), 0)
  const extra = correct.text.length - longestOther
  // The second test catches short options, where 24 characters is never reached.
  if (extra > LONGER_BY_CHARS || (extra >= 12 && correct.text.length >= longestOther * 1.5)) {
    return 'correct answer is clearly longer than the other options'
  }
  return null
}

export function looksLikeSimpleRecall(prompt: string): boolean {
  return (
    /\bwhich (terraform |aws cli )?command\b/i.test(prompt) ||
    /\bwhich of the following commands?\b/i.test(prompt) ||
    /\baws cli commands?\b/i.test(prompt) ||
    /\bwhat is the correct command\b/i.test(prompt) ||
    /\bwhich resource type\b/i.test(prompt) ||
    /\bwhich (iac )?tool should you\b/i.test(prompt) ||
    /\bwhich of the following syntax\b/i.test(prompt) ||
    /\bcorrect syntax for defining\b/i.test(prompt) ||
    /\bwhat is the (primary )?purpose of\b/i.test(prompt) ||
    /^which of the following is the correct way to\b/i.test(prompt) ||
    /\bwhich (terraform )?(meta-?argument|block)\b/i.test(prompt) ||
    /\bcommand sequence\b/i.test(prompt) ||
    /\bidentify the resource block\b/i.test(prompt) ||
    /\bwhat is the name of the resource\b/i.test(prompt) ||
    /\bwhat command sequence\b/i.test(prompt) ||
    /\bwhich data source\b/i.test(prompt) ||
    /\bidentify the lambda function\b/i.test(prompt) ||
    /\bwhat attributes define\b/i.test(prompt) ||
    /\bwhat is the ['"`]?(resource|provider|variable|output|module)['"`]? block\b/i.test(prompt)
  )
}

/**
 * True when the stem points to a configuration, snippet, or scenario it does not show.
 * Generation drops these drafts. Staff edits are not blocked by it.
 */
export function refersToMissingMaterial(prompt: string): boolean {
  const refers =
    /\b(the )?(provided|following|above) (terraform )?(configuration|config|code|snippet|policy|role|resource block|provider block)\b/i.test(
      prompt,
    ) ||
    /\bgiven the provided\b/i.test(prompt) ||
    /\baccording to the (following|provided)\b/i.test(prompt) ||
    // Up to four words may name the material, as in "given an AWS Lambda function code snippet".
    // A clause word ends the name, so "given a template whose configuration sets..." is not matched.
    /\bgiven (?:a|an|the) (?:(?!(?:that|where|whose|which|with)\b)[\w-]+ ){0,4}(?:configuration|config|snippet)\b/i.test(
      prompt,
    ) ||
    /\bgiven a scenario,/i.test(prompt) ||
    /\bdebug(ging)? (a |the )?(terraform )?(configuration|config)\b/i.test(prompt) ||
    /\bconfiguration file contains\b/i.test(prompt) ||
    /\bpredict the output of (a |the )?(terraform )?(plan|apply)\b/i.test(prompt)
  if (!refers) return false
  // The material is shown when the stem has a code block, inline code after a colon, or HCL.
  return !/(```|:\s*`[^`\n]+`|resource\s+"|variable\s+"|provider\s+"|authorization_type\s*=|=\s*")/.test(
    prompt,
  )
}

const NOT_JSON = 'model reply was not JSON'

/**
 * Reads the JSON in a model reply, with or without a fence or a preamble.
 * The error it throws never quotes the reply, because a reply can carry
 * lesson text and errors are logged.
 */
export function parseModelJson(text: string): unknown {
  let body = text.trim()
  if (/^```/.test(body)) {
    body = body.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  }
  try {
    return JSON.parse(body) as unknown
  } catch {
    // Fall through to balanced extraction when the reply has a preamble.
  }
  const start = indexOfJsonStart(body)
  if (start < 0) throw new Error(NOT_JSON)
  const slice = extractBalancedJson(body, start)
  try {
    return JSON.parse(slice) as unknown
  } catch {
    // Fall through to repair.
  }
  try {
    return JSON.parse(repairModelJson(slice)) as unknown
  } catch {
    // JSON.parse quotes the text it could not read, so its error is not passed on.
    throw new Error(NOT_JSON)
  }
}

function repairModelJson(slice: string): string {
  const plain = repairStructure(convertSingleQuotedStrings(slice))
  try {
    JSON.parse(plain)
    return plain
  } catch {
    // Curly quotes may be the delimiters, so straighten them only as a last resort.
  }
  const normalized = slice.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'")
  return repairStructure(convertSingleQuotedStrings(normalized))
}

/** Quotes bare keys and drops trailing commas. Text inside strings is left alone. */
function repairStructure(text: string): string {
  return text.replace(
    /"(?:\\.|[^"\\])*"|(?<=[{,]\s*)[A-Za-z_]\w*(?=\s*:)|,(?=\s*[}\]])/g,
    (token) => {
      if (token.startsWith('"')) return token
      return token === ',' ? '' : `"${token}"`
    },
  )
}

function convertSingleQuotedStrings(text: string): string {
  let out = ''
  let inDouble = false
  let escape = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (inDouble) {
      out += ch
      if (escape) escape = false
      else if (ch === '\\') escape = true
      else if (ch === '"') inDouble = false
      continue
    }
    if (ch === '"') {
      inDouble = true
      out += ch
      continue
    }
    if (ch !== "'") {
      out += ch
      continue
    }
    let value = ''
    let innerEscape = false
    i += 1
    for (; i < text.length; i += 1) {
      const inner = text[i]
      if (innerEscape) {
        value += inner === "'" ? "'" : `\\${inner}`
        innerEscape = false
        continue
      }
      if (inner === '\\') {
        innerEscape = true
        continue
      }
      if (inner === "'") break
      value += inner
    }
    out += JSON.stringify(value)
  }
  return out
}

function indexOfJsonStart(text: string): number {
  const objectStart = text.indexOf('{')
  const arrayStart = text.indexOf('[')
  if (objectStart < 0) return arrayStart
  if (arrayStart < 0) return objectStart
  return Math.min(objectStart, arrayStart)
}

function extractBalancedJson(text: string, start: number): string {
  const open = text[start]
  const close = open === '{' ? '}' : ']'
  let depth = 0
  let quote: '"' | "'" | null = null
  let escape = false
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i]
    if (quote) {
      if (escape) escape = false
      else if (ch === '\\') escape = true
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === open) depth += 1
    else if (ch === close) {
      depth -= 1
      if (depth === 0) return text.slice(start, i + 1)
    }
  }
  throw new Error(NOT_JSON)
}
