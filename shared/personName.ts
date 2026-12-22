/** Cognito sub, long usernames, and mostly-numeric ids are not a first name. */
export function looksLikeAccountId(value: string): boolean {
  const token = value.trim()
  if (!token) return true
  if (/\s/.test(token)) return false
  if (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      token,
    )
  ) {
    return true
  }
  if (token.length >= 20) return true
  const digits = token.replace(/\D/g, '').length
  return digits >= 4 && digits / token.length >= 0.4
}

/** A name the student can be shown. Emails and account ids are not names. */
export function usablePersonName(value: string | null | undefined): string {
  const raw = (value ?? '').replace(/\s+/g, ' ').trim()
  if (!raw || raw.includes('@') || looksLikeAccountId(raw)) return ''
  return raw
}

/**
 * Turn a federated login handle (`eden`, `ekmckenzie26`) into a scoreboard-friendly
 * label. Returns empty when the token still looks like an opaque account id.
 */
export function friendlyHandleFromToken(value: string | null | undefined): string {
  const raw = (value ?? '').trim()
  if (!raw) return ''
  const segment = raw.split(/[._-]+/).find((part) => part.trim()) ?? raw
  if (!segment || looksLikeAccountId(segment)) return ''
  if (segment.length === 1) return segment.toUpperCase()
  return segment.charAt(0).toUpperCase() + segment.slice(1).toLowerCase()
}