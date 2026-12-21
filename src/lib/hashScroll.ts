/** Read a document id from a location hash such as `#official-exam-breakdown`. */
export function idFromHash(hash: string): string | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash
  if (!raw) return null
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

type HashScrollOptions = {
  getElementById?: (id: string) => { scrollIntoView: (opts?: ScrollIntoViewOptions) => void } | null
  schedule?: (callback: () => void) => number
  cancel?: (handle: number) => void
  maxAttempts?: number
}

/**
 * Scroll to the hash target after it exists in the DOM.
 * Retries because Practice waits on the auth check before the card mounts.
 */
export function scrollToLocationHash(
  hash: string,
  options: HashScrollOptions = {},
): () => void {
  const id = idFromHash(hash)
  if (!id) return () => {}

  const getElementById =
    options.getElementById ?? ((value: string) => document.getElementById(value))
  const schedule =
    options.schedule ?? ((callback: () => void) => window.requestAnimationFrame(callback))
  const cancel =
    options.cancel ?? ((handle: number) => window.cancelAnimationFrame(handle))
  const maxAttempts = options.maxAttempts ?? 30

  let cancelled = false
  let attempts = 0
  let handle = 0

  const tick = () => {
    if (cancelled) return
    attempts += 1
    const element = getElementById(id)
    if (element) {
      element.scrollIntoView({ block: 'start' })
      return
    }
    if (attempts < maxAttempts) {
      handle = schedule(tick)
    }
  }

  tick()

  return () => {
    cancelled = true
    if (handle) cancel(handle)
  }
}
