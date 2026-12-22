export function usableDisplayNameFromDirectory(
  value: string | null | undefined,
): string {
  const name = (value ?? '').trim().replace(/\s+/g, ' ')
  if (!name || name.includes('@')) return ''
  return name.slice(0, 80)
}

/** Display name from an IAM Identity Center directory user record (skips email-like values). */
export function directoryDisplayNameFromUser(user: {
  DisplayName?: string
  Name?: { GivenName?: string; FamilyName?: string }
}): string {
  const display = (user.DisplayName ?? '').trim().replace(/\s+/g, ' ')
  if (display && !display.includes('@')) return display.slice(0, 80)
  const given = (user.Name?.GivenName ?? '').trim()
  const family = (user.Name?.FamilyName ?? '').trim()
  return [given, family].filter(Boolean).join(' ').slice(0, 80)
}