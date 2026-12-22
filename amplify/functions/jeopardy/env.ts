export function table(name: string): string {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`${name} is not configured`)
  return value
}

export function bankTableName(): string {
  return table('BANK_ITEM_TABLE_NAME')
}

export function bankIndexName(): string {
  return process.env.BANK_ITEM_INDEX_NAME?.trim() || 'bankItemsByCertAndStatus'
}

export function sessionTableName(): string {
  return table('JEOPARDY_SESSION_TABLE_NAME')
}

export function joinCodeTableName(): string {
  return table('JEOPARDY_JOIN_CODE_TABLE_NAME')
}

export function participantTableName(): string {
  return table('JEOPARDY_PARTICIPANT_TABLE_NAME')
}

export function roundTableName(): string {
  return table('JEOPARDY_ROUND_TABLE_NAME')
}

export function submissionTableName(): string {
  return table('JEOPARDY_SUBMISSION_TABLE_NAME')
}

export function submissionIndexName(): string {
  return (
    process.env.JEOPARDY_SUBMISSION_INDEX_NAME?.trim() ||
    'jeopardySubmissionsBySessionIdAndStudentRound'
  )
}

export function studentProfileTableName(): string {
  return table('STUDENT_PROFILE_TABLE_NAME')
}

export function tournamentTableName(): string {
  return table('JEOPARDY_TOURNAMENT_TABLE_NAME')
}

export function tournamentEntryTableName(): string {
  return table('JEOPARDY_TOURNAMENT_ENTRY_TABLE_NAME')
}

export function sessionTournamentIndexName(): string {
  return (
    process.env.JEOPARDY_SESSION_TOURNAMENT_INDEX_NAME?.trim() ||
    'jeopardySessionsByTournamentId'
  )
}

export function identityStoreId(): string | undefined {
  const value = process.env.IDENTITY_STORE_ID?.trim()
  return value || undefined
}