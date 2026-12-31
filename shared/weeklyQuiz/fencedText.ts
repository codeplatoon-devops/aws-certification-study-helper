export type TextPart = { code: boolean; text: string }

/** A Markdown code fence on a line of its own, with or without a language tag. */
const FENCE_LINE = /^\s*```[\w+#.-]*\s*$/

/**
 * Splits quiz text into plain text and fenced code, so a page can show code as code.
 * Fence lines are left out. A fence that is never closed makes the rest of the text code.
 * Backticks that share a line with other text are not fences and stay as written.
 */
export function fencedParts(text: string): TextPart[] {
  const parts: TextPart[] = []
  let code = false
  let lines: string[] = []
  const close = () => {
    const body = lines.join('\n')
    // Indentation matters in code. Text only loses the blank lines next to a block.
    if (body.trim()) parts.push({ code, text: code ? body : body.trim() })
    lines = []
  }
  for (const line of text.split(/\r?\n/)) {
    if (FENCE_LINE.test(line)) {
      close()
      code = !code
    } else {
      lines.push(line)
    }
  }
  close()
  return parts
}
