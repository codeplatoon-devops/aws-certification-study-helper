import { isBankReviewer, type BankIdentity } from '../bankReview.ts'

export function playerSub(identity: BankIdentity | null | undefined): string {
  const sub = identity?.sub?.trim()
  if (sub) return sub
  const username = identity?.username?.trim()
  if (username) return username
  return ''
}

export function parseSubList(raw: unknown): string[] {
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown
      if (Array.isArray(parsed)) {
        return parsed.map((value) => String(value).trim()).filter(Boolean)
      }
    } catch {
      return raw
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)
    }
  }
  if (Array.isArray(raw)) {
    return raw.map((value) => String(value).trim()).filter(Boolean)
  }
  return []
}

export function isSessionHost(
  identity: BankIdentity | null | undefined,
  hostSub: string,
  coHostSubs: string[],
): boolean {
  if (!isBankReviewer(identity)) return false
  const sub = playerSub(identity)
  if (!sub) return false
  if (sub === hostSub) return true
  return coHostSubs.includes(sub)
}

/** Session host/co-host must not join as a player (they receive the answer key as host). */
export function hostCannotJoinAsPlayer(
  identity: BankIdentity | null | undefined,
  hostSub: string,
  coHostSubs: string[],
): boolean {
  const sub = playerSub(identity)
  if (!sub) return false
  if (sub === hostSub) return true
  return coHostSubs.includes(sub)
}
