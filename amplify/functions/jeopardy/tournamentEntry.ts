import { JeopardyError } from '../../../shared/jeopardy/errors.ts'
import { getTournamentEntry, putTournamentEntry } from './repo.ts'
import type { SessionRow } from './sessionModel.ts'
import { roomRole } from './sessionModel.ts'

export async function assertCanJoinHeatRoom(
  session: SessionRow,
  studentSub: string,
): Promise<void> {
  if (!session.tournamentId || roomRole(session) !== 'heat') return
  const existing = await getTournamentEntry(session.tournamentId, studentSub)
  if (
    existing?.heatSessionId &&
    existing.heatSessionId !== session.id
  ) {
    throw new JeopardyError(
      'FORBIDDEN',
      'Already registered in another heat room',
    )
  }
}

export async function registerHeatTournamentEntry(
  session: SessionRow,
  studentSub: string,
  displayName: string,
): Promise<void> {
  if (!session.tournamentId || roomRole(session) !== 'heat') return
  const existing = await getTournamentEntry(session.tournamentId, studentSub)
  if (existing?.heatSessionId && existing.heatSessionId !== session.id) {
    throw new JeopardyError('FORBIDDEN', 'Already registered in another heat room')
  }
  await putTournamentEntry({
    tournamentId: session.tournamentId,
    studentSub,
    displayName,
    heatSessionId: session.id,
    roomLabel: session.roomLabel ?? 'Heat',
    heatScore: 0,
    heatAnswered: 0,
    heatCorrect: 0,
    qualified: existing?.qualified,
  })
}