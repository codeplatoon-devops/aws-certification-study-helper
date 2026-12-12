export type ColorScheme = 'light' | 'dark'

const STORAGE_KEY = 'aws-cert-color-scheme'

export function readColorScheme(): ColorScheme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored === 'light' || stored === 'dark') return stored
  } catch {
    // Private mode can block storage. Fall through to the system preference.
  }
  if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) return 'dark'
  return 'light'
}

/** shadcn uses `.dark`. Syncfusion Fluent 2 uses `.e-dark-mode` on an ancestor. */
export function applyColorScheme(scheme: ColorScheme) {
  const dark = scheme === 'dark'
  for (const el of [document.documentElement, document.body]) {
    el.classList.toggle('dark', dark)
    el.classList.toggle('e-dark-mode', dark)
  }
}

export function storeColorScheme(scheme: ColorScheme) {
  try {
    localStorage.setItem(STORAGE_KEY, scheme)
  } catch {
    // The class list still updates for this visit.
  }
  applyColorScheme(scheme)
}
