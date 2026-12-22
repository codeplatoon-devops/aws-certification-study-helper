import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb'
import { JeopardyError } from '../../../shared/jeopardy/errors.ts'
import { getTournamentEntry, tournamentEntryTableName } from './repo.ts'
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

export function heatTournamentEntryPutItem(
  session: SessionRow,
  studentSub: string,
  displayName: string,
): NonNullable<TransactWriteCommandInput['TransactItems']>[number] | null {
  if (!session.tournamentId || roomRole(session) !== 'heat') return null
  return {
    Put: {
      TableName: tournamentEntryTableName(),
      Item: {
        tournamentId: session.tournamentId,
        studentSub,
        displayName,
        heatSessionId: session.id,
        roomLabel: session.roomLabel ?? 'Heat',
        heatScore: 0,
        heatAnswered: 0,
        heatCorrect: 0,
      },
      ConditionExpression:
        'attribute_not_exists(studentSub) OR heatSessionId = :sessionId',
      ExpressionAttributeValues: {
        ':sessionId': session.id,
      },
    },
  }
}