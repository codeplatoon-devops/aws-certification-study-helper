import { usablePersonName } from '../personName.ts'
import { DISPLAY_NAME_MAX } from './constants.ts'

export function jeopardyDisplayNameFromIdentity(input: {
  givenName?: string | null
  preferredName?: string | null
  fallbackIndex?: number
}): string {
  const fromGiven = usablePersonName(input.givenName)
  const fromPreferred = usablePersonName(input.preferredName)
  const base = fromGiven || fromPreferred
  if (base) return capDisplayName(base)
  const index = input.fallbackIndex ?? 1
  return capDisplayName(`Student ${index}`)
}

export function capDisplayName(name: string): string {
  const trimmed = name.replace(/\s+/g, ' ').trim()
  if (trimmed.length <= DISPLAY_NAME_MAX) return trimmed
  return trimmed.slice(0, DISPLAY_NAME_MAX).trim()
}

/** Assign unique display names on the roster (case-insensitive). */
export function dedupeDisplayNames(names: string[]): string[] {
  const used = new Set<string>()
  return names.map((name, index) => {
    let candidate = capDisplayName(name) || `Student ${index + 1}`
    let suffix = 2
    while (used.has(candidate.toLowerCase())) {
      const stem = capDisplayName(name) || `Student ${index + 1}`
      const tag = ` ${suffix}`
      const maxStem = DISPLAY_NAME_MAX - tag.length
      candidate = `${stem.slice(0, Math.max(1, maxStem))}${tag}`
      suffix += 1
    }
    used.add(candidate.toLowerCase())
    return candidate
  })
}