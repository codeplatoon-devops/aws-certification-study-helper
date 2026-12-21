import type { SessionStatus } from './constants.ts'

export type TieSessionSlice = {
  tiebreakChoicePending?: boolean
  status: SessionStatus | string
}

/** Host must resolve a first-place tie before any normal main-round setup/open. */
export function tieChoicePending(session: TieSessionSlice): boolean {
  return Boolean(
    session.tiebreakChoicePending &&
      session.status !== 'tiebreak' &&
      session.status !== 'finished',
  )
}

export function mainRoundPlayAllowed(session: TieSessionSlice): boolean {
  if (session.status === 'tiebreak') return false
  if (tieChoicePending(session)) return false
  return true
}