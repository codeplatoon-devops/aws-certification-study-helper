export type JeopardyReviewFlag = {
  note: string
  flaggedAt: string
  flaggedBy: string
  sessionId: string
  roundNumber: number
}

export function parseReviewFlagJson(raw: unknown): JeopardyReviewFlag | null {
  if (typeof raw !== 'string' || !raw.trim()) return null
  try {
    const parsed = JSON.parse(raw) as JeopardyReviewFlag
    if (
      typeof parsed.note === 'string' &&
      typeof parsed.flaggedAt === 'string' &&
      typeof parsed.flaggedBy === 'string' &&
      typeof parsed.sessionId === 'string' &&
      typeof parsed.roundNumber === 'number'
    ) {
      return parsed
    }
  } catch {
    return null
  }
  return null
}

export function appendJeopardyFlagToNotes(
  existingNotes: string | undefined,
  flag: JeopardyReviewFlag,
): string {
  const prefix = existingNotes?.trim() ? `${existingNotes.trim()}\n` : ''
  const line = `JeopardyReview (session ${flag.sessionId} round ${flag.roundNumber}, ${flag.flaggedAt}): ${flag.note.trim()}`
  return `${prefix}${line}`.slice(0, 1000)
}