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

const RETURN_PATH_KEY = 'study-return-path'
const SKIP_REMEMBER_KEY = 'study-return-path-skip'

/** Only an in-app path may be used after sign-in. */
export function safeReturnPath(value: unknown): string {
  if (typeof value !== 'string') return '/dashboard'
  if (!value.startsWith('/') || value.startsWith('//')) return '/dashboard'
  if (value.includes('://') || value.includes('\\')) return '/dashboard'
  return value
}

/** Keep the signed-out deep link across the Identity Center redirect. */
export function rememberReturnPath(value: unknown): void {
  const path = safeReturnPath(value)
  if (path === '/dashboard' && value !== '/dashboard') return
  try {
    sessionStorage.setItem(RETURN_PATH_KEY, path)
  } catch {
    // Ignore storage failures.
  }
}

function readStoredReturnPath(): string | null {
  try {
    return sessionStorage.getItem(RETURN_PATH_KEY)
  } catch {
    return null
  }
}

/** Read the stored return path without deleting it. Safe during render. */
export function peekReturnPath(fallback: unknown = '/dashboard'): string {
  const stored = readStoredReturnPath()
  if (stored) return safeReturnPath(stored)
  return safeReturnPath(fallback)
}

/** Drop the stored return path after the destination page has mounted. */
export function clearReturnPath(): void {
  try {
    sessionStorage.removeItem(RETURN_PATH_KEY)
  } catch {
    // Ignore storage failures.
  }
}

/**
 * After an explicit sign-out, RequireAuth still sees the page the student
 * just left. Skip restashing that URL so the next sign-in starts at dashboard.
 */
export function skipRememberingCurrentPath(value: unknown): void {
  const path = safeReturnPath(value)
  try {
    sessionStorage.setItem(SKIP_REMEMBER_KEY, path)
  } catch {
    // Ignore storage failures.
  }
}

export function shouldSkipRememberingReturnPath(here: unknown): boolean {
  try {
    const skip = sessionStorage.getItem(SKIP_REMEMBER_KEY)
    return Boolean(skip && skip === safeReturnPath(here))
  } catch {
    return false
  }
}

export function clearSkipRememberingReturnPath(): void {
  try {
    sessionStorage.removeItem(SKIP_REMEMBER_KEY)
  } catch {
    // Ignore storage failures.
  }
}

/** Read and clear the stored return path. Falls back to `/dashboard`. */
export function takeReturnPath(fallback: unknown = '/dashboard'): string {
  const stored = readStoredReturnPath()
  clearReturnPath()
  if (stored) return safeReturnPath(stored)
  return safeReturnPath(fallback)
}
