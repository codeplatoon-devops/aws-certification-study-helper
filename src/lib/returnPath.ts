/**
 * Cognito callbacks are exact origins. 127.0.0.1 and a LAN address are not
 * localhost, and Amplify refuses to start OAuth from any other origin.
 * Returns the same URL on the localhost callback, or null when this origin
 * is already allowed.
 */
export function sameOriginSignInUrl(
  href: string,
  redirectSignInUris: readonly string[],
): string | null {
  const here = new URL(href)
  const allowed = redirectSignInUris.flatMap((uri) => {
    try {
      return [new URL(uri)]
    } catch {
      return []
    }
  })
  if (allowed.some((url) => url.origin === here.origin)) return null
  const local = allowed.find((url) => url.hostname === 'localhost')
  if (!local) return null
  const next = new URL(here.href)
  next.protocol = local.protocol
  next.hostname = local.hostname
  next.port = local.port
  return next.href
}

/** Only an in-app path may be used after sign-in. */
export function safeReturnPath(value: unknown): string {
  if (typeof value !== 'string') return '/dashboard'
  if (!value.startsWith('/') || value.startsWith('//')) return '/dashboard'
  if (value.includes('://') || value.includes('\\')) return '/dashboard'
  return value
}
