const ACTIVE_KEY = 'jeopardy-active-session'

type ActiveSession = {
  sessionId: string
  savedAt: string
}

export function readActiveJeopardySession(): ActiveSession | null {
  try {
    const raw = sessionStorage.getItem(ACTIVE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as ActiveSession
    if (!parsed?.sessionId) return null
    return parsed
  } catch {
    return null
  }
}

export function writeActiveJeopardySession(sessionId: string): void {
  try {
    sessionStorage.setItem(
      ACTIVE_KEY,
      JSON.stringify({ sessionId, savedAt: new Date().toISOString() }),
    )
  } catch {
    /* sessionStorage may be unavailable */
  }
}

export function clearActiveJeopardySession(): void {
  try {
    sessionStorage.removeItem(ACTIVE_KEY)
  } catch {
    /* ignore */
  }
}