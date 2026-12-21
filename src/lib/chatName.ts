import { looksLikeAccountId, usablePersonName } from '../../shared/personName.ts'

export { looksLikeAccountId, usablePersonName } from '../../shared/personName.ts'

function present(word: string): string {
  if (!word) return ''
  if (word === word.toLowerCase()) {
    return word.charAt(0).toUpperCase() + word.slice(1)
  }
  return word
}

/**
 * School sign-in given name wins. The Settings value is the fallback when
 * Identity Center did not send one.
 */
export function givenNameForChat(
  identityGiven: string | null | undefined,
  profileGiven: string | null | undefined,
): string {
  return usablePersonName(identityGiven) || usablePersonName(profileGiven)
}

function firstHumanWord(
  value: string | null | undefined,
  splitOnPunctuation: boolean,
): string {
  const raw = value?.trim() ?? ''
  if (!raw || looksLikeAccountId(raw)) return ''
  const parts = (splitOnPunctuation ? raw.split(/[\s._-]+/) : raw.split(/\s+/))
    .map((part) => part.trim())
    .filter(Boolean)
  const word = parts.find((part) => !looksLikeAccountId(part)) ?? ''
  return present(word)
}

/**
 * Name shown on tutor bubbles and used when the model addresses the student.
 * Never returns a Cognito sub, username, or email.
 */
export function chatFirstName(input: {
  preferredName?: string | null
  givenName?: string | null
  email?: string | null
}): string {
  const fromPreferred = firstHumanWord(usablePersonName(input.preferredName), false)
  if (fromPreferred) return fromPreferred
  const fromGiven = firstHumanWord(input.givenName, false)
  if (fromGiven) return fromGiven
  const email = input.email?.trim()
  if (email?.includes('@')) {
    const fromEmail = firstHumanWord(email.split('@')[0], true)
    if (fromEmail) return fromEmail
  }
  return 'You'
}
