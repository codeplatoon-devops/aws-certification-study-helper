/** A generated question must carry a passage copied from the lesson it cites. */

/** Fewer words than this and a quote could match almost anywhere. */
export const MIN_SOURCE_QUOTE_WORDS = 4

type Word = { word: string; start: number; end: number }

const WORD_CHAR = /[a-z0-9_]/i

/**
 * The words of a passage in order, with where each sits in the text: letters,
 * digits, and underscores, lowercased. Markdown marks, punctuation, and spacing
 * are dropped, because the model reflows code and prose when it copies.
 * Underscores stay: they are part of identifiers such as aws_s3_object.
 */
function quoteWords(text: string): Word[] {
  const blank = (match: string) => ' '.repeat(match.length)
  // Blanked rather than removed, so each word keeps its place in the text.
  const masked = text
    // Code fence markers and their language tags.
    .replace(/```[a-z0-9_+-]*/gi, blank)
    // Link targets: [label](target) keeps its label.
    .replace(/(\[[^\]]*)(\]\([^)]*\))/g, (_match, label: string, target: string) => label + blank(target))
    // Line breaks and tabs the model wrote as a backslash and a letter.
    .replace(/\\[nrt]/g, blank)
  return [...masked.matchAll(/[a-z0-9_]+/gi)].map((match) => ({
    word: match[0].toLowerCase(),
    start: match.index,
    end: match.index + match[0].length,
  }))
}

/**
 * The passage the quote was copied from, as the text itself has it, or null.
 * The quote's words must appear in the text in the same order with nothing
 * between them. The passage takes in the marks attached to its first and last
 * word and, when nothing else is on the line, the marker or indentation that
 * starts it and the marks that end it.
 */
export function quoteSpan(quote: string, text: string): string | null {
  const wanted = quoteWords(quote).map((row) => row.word)
  if (wanted.length < MIN_SOURCE_QUOTE_WORDS) return null
  const words = quoteWords(text)
  let first = -1
  for (let at = 0; at + wanted.length <= words.length && first < 0; at += 1) {
    if (wanted.every((word, offset) => words[at + offset].word === word)) first = at
  }
  if (first < 0) return null

  let start = words[first].start
  while (start > 0 && !/\s/.test(text[start - 1]) && !WORD_CHAR.test(text[start - 1])) start -= 1
  let lineStart = start
  while (lineStart > 0 && text[lineStart - 1] !== '\n' && !WORD_CHAR.test(text[lineStart - 1])) {
    lineStart -= 1
  }
  if (lineStart === 0 || text[lineStart - 1] === '\n') start = lineStart

  let end = words[first + wanted.length - 1].end
  // A link target the last word labels, then closing marks.
  end += text.slice(end).match(/^(?:\]\([^)]*\))?[^\sa-z0-9_]*/i)?.[0].length ?? 0
  const lineRest = text.slice(end).match(/^[^\na-z0-9_]*/i)?.[0] ?? ''
  if (end + lineRest.length === text.length || text[end + lineRest.length] === '\n') {
    end += lineRest.trimEnd().length
  }
  return text.slice(start, end)
}

/** True when the quote is a passage of the text. */
export function quoteInText(quote: string, text: string): boolean {
  return quoteSpan(quote, text) !== null
}
