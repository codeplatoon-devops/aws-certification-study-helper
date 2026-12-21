const STORAGE_KEY = 'jeopardy-muted'

/** Default muted per classroom audio policy. */
export function readJeopardyMuted(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw === null) return true
    return raw === 'true'
  } catch {
    return true
  }
}

export function writeJeopardyMuted(muted: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, muted ? 'true' : 'false')
  } catch {
    /* localStorage blocked */
  }
}