/** Known HTML tags only — keep AWS placeholders like <bucket-name>. */
const BANK_HTML_TAG_RE =
  /<\/?(?:br|b|i|em|strong|p|span|div|u|s|ul|ol|li|hr|sub|sup)\b[^>]*>/gi

/**
 * Strip HTML line breaks and simple tags from bank stems/options/answers so
 * students never see literal <br/> and grading compares the same plain text.
 */
export function sanitizeBankText(value: string): string {
  return String(value ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(BANK_HTML_TAG_RE, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .trim()
}

/**
 * Sanitize a student answer for persistence and History rescoring.
 * Multi-select JSON arrays sanitize each element; plain text is stripped once.
 */
export function sanitizeStudentAnswer(given: string): string {
  const raw = String(given ?? '').trim()
  if (!raw) return ''
  if (raw.startsWith('[')) {
    try {
      const parsed = JSON.parse(raw) as unknown
      if (Array.isArray(parsed)) {
        return JSON.stringify(parsed.map((part) => sanitizeBankText(String(part))))
      }
    } catch {
      /* fall through */
    }
  }
  return sanitizeBankText(raw)
}
