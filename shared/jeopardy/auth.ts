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

export function staffCannotJoinAsPlayer(
  identity: BankIdentity | null | undefined,
  _hostSub: string,
  _coHostSubs: string[],
): boolean {
  return isBankReviewer(identity)
}
