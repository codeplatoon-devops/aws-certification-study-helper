export type JeopardyReviewFlag = {
  note: string
  flaggedAt: string
  flaggedBy: string
  sessionId: string
  roundNumber: number
  bankItemId?: string
  permanentLabel?: string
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

export function formatJeopardyReviewFlagLine(flag: JeopardyReviewFlag, maxLength = 1000): string {
  const cite = flag.permanentLabel ? ` ${flag.permanentLabel}` : ''
  const prefix = `JeopardyReview${cite} (session ${flag.sessionId} round ${flag.roundNumber}, ${flag.flaggedAt}): `
  const room = Math.max(0, maxLength - prefix.length)
  const noteBody = flag.note.trim().slice(0, room)
  return `${prefix}${noteBody}`
}

export function appendJeopardyFlagToNotes(
  existingNotes: string | undefined,
  flag: JeopardyReviewFlag,
): string {
  const line = formatJeopardyReviewFlagLine(flag)
  const max = 1000
  const room = max - line.length - 1
  const trimmedExisting = (existingNotes ?? '').trim().slice(0, Math.max(0, room))
  return trimmedExisting ? `${trimmedExisting}\n${line}` : line
}