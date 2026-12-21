import type { JeopardyEventPayload } from '../../../shared/jeopardy/constants.ts'
import type { SessionRow } from './sessionModel.ts'

export function sessionEvent(
  session: SessionRow,
  eventType: string,
): JeopardyEventPayload {
  return {
    sessionId: session.id,
    stateVersion: session.stateVersion,
    phase: session.phase,
    eventType,
  }
}