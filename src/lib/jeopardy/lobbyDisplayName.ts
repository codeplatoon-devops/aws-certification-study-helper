/** Prefill the lobby scoreboard input only before the student touches it. */
export function shouldPrefillJeopardyLobbyDisplayName(input: {
  hasUser: boolean
  displayName: string
  displayNameEdited: boolean
}): boolean {
  return (
    input.hasUser &&
    !input.displayName.replace(/\s+/g, ' ').trim() &&
    !input.displayNameEdited
  )
}

/** Only send a lobby name when the student explicitly edited the field (not a prefilled handle). */
export function lobbyDisplayNameForJoin(input: {
  value: string
  userEdited: boolean
}): string | undefined {
  if (!input.userEdited) return undefined
  const trimmed = input.value.replace(/\s+/g, ' ').trim()
  return trimmed || undefined
}