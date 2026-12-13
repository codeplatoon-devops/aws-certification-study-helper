/** Cognito sub, long usernames, and mostly-numeric ids are not a first name. */
export function looksLikeAccountId(value: string): boolean {
  const token = value.trim()
  if (!token) return true
  // A phrase can contain a year or a number. Account ids do not contain spaces.
  if (/\s/.test(token)) return false
  if (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      token,
    )
  ) {
    return true
  }
  if (token.length >= 20) return true
  const digits = token.replace(/\D/g, '').length
  return digits >= 4 && digits / token.length >= 0.4
}

function present(word: string): string {
  if (!word) return ''
  if (word === word.toLowerCase()) {
    return word.charAt(0).toUpperCase() + word.slice(1)
  }
  return word
}

/** A preferred name the student can be shown. Emails and account ids are not names. */
export function usablePersonName(value: string | null | undefined): string {
  const raw = (value ?? '').replace(/\s+/g, ' ').trim()
  if (!raw || raw.includes('@') || looksLikeAccountId(raw)) return ''
  return raw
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
