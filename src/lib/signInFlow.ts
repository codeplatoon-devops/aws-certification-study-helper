const STARTED_KEY = 'study-signin-started'
const SIGNED_OUT_KEY = 'study-signin-signed-out'

let redirectIssuedThisLoad = false

export type AutoSignInInput = {
  isLoading: boolean
  isAuthenticated: boolean
  search: string
  fallback: boolean
  started: boolean
  signedOut: boolean
  redirectIssuedThisLoad: boolean
}

/** Start Identity Center sign-in unless the student is already in, still loading, signed out, or returning from a started redirect. */
export function shouldAutoStartSignIn(input: AutoSignInInput): boolean {
  if (input.isLoading || input.isAuthenticated || input.fallback) return false
  if (input.signedOut || input.redirectIssuedThisLoad) return false
  if (input.started) return false
  const params = new URLSearchParams(
    input.search.startsWith('?') ? input.search.slice(1) : input.search,
  )
  if (params.has('error') || params.has('code') || params.has('state')) {
    return false
  }
  return true
}

/** Cognito error returns must land on the fallback page so auto sign-in cannot loop. */
export function oauthReturnPath(search: string): string | null {
  const params = new URLSearchParams(
    search.startsWith('?') ? search.slice(1) : search,
  )
  const error = params.get('error')
  if (!error) return null
  return `/login?error=${encodeURIComponent(error)}`
}

export function markSignInStarted(): void {
  redirectIssuedThisLoad = true
  try {
    sessionStorage.setItem(STARTED_KEY, '1')
  } catch {
    // Ignore storage failures.
  }
}

export function clearSignInStarted(): void {
  redirectIssuedThisLoad = false
  try {
    sessionStorage.removeItem(STARTED_KEY)
  } catch {
    // Ignore storage failures.
  }
}

export function hasSignInStarted(): boolean {
  try {
    return sessionStorage.getItem(STARTED_KEY) === '1'
  } catch {
    return false
  }
}

export function markSignedOut(): void {
  try {
    sessionStorage.setItem(SIGNED_OUT_KEY, '1')
  } catch {
    // Ignore storage failures.
  }
}

export function clearSignedOut(): void {
  try {
    sessionStorage.removeItem(SIGNED_OUT_KEY)
  } catch {
    // Ignore storage failures.
  }
}

export function hasSignedOut(): boolean {
  try {
    return sessionStorage.getItem(SIGNED_OUT_KEY) === '1'
  } catch {
    return false
  }
}

export function hasRedirectIssuedThisLoad(): boolean {
  return redirectIssuedThisLoad
}
