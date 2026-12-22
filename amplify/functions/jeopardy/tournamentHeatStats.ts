import { parseAnswerIndexes } from '../../../shared/jeopardy/graderBridge.ts'
import {
  listParticipants,
  listRounds,
  querySubmissionsForStudent,
} from './repo.ts'
import type { ParticipantRow, SessionRow } from './sessionModel.ts'

export type LiveAccuracy = { answered: number; correct: number }

export async function liveAccuracyForParticipant(
  sessionId: string,
  studentSub: string,
): Promise<LiveAccuracy> {
  const voidedRounds = new Set(
    (await listRounds(sessionId))
      .filter((row) => row.voided)
      .map((row) => row.roundNumber),
  )
  const subs = await querySubmissionsForStudent(sessionId, studentSub)
  let answered = 0
  let correct = 0
  for (const submission of subs) {
    if (!submission.answerJson) continue
    const roundNo = Number(submission.roundStudent.slice(0, 4))
    if (voidedRounds.has(roundNo)) continue
    const indexes = parseAnswerIndexes(submission.answerJson)
    if (indexes.length === 0) continue
    answered += 1
    if (submission.correct) correct += 1
  }
  return { answered, correct }
}

export async function syncHeatParticipantsToScores(
  session: SessionRow,
): Promise<ParticipantRow[]> {
  return listParticipants(session.id)
}