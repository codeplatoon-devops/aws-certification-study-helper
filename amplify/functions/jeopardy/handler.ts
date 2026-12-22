import type { BankIdentity } from '../../../shared/bankReview.ts'
import { JeopardyError } from '../../../shared/jeopardy/errors.ts'
import { normalizeBankIdentity } from '../../../shared/jeopardy/identityClaims.ts'
import { createJeopardySession, joinJeopardySession } from './createJoin.ts'
import {
  advanceJeopardySession,
  configureJeopardyTimer,
  flagJeopardyQuestion,
  getJeopardyDomainBoard,
  getJeopardyMissedReview,
  getJeopardyState,
  renameJeopardyParticipant,
  setJeopardyRoundSetup,
  submitJeopardyAnswer,
} from './gameplay.ts'
import {
  claimTournamentRoom,
  closeTournamentHeats,
  computeTournamentQualifiers,
  createJeopardyTournament,
  createTournamentRoom,
  getJeopardyTournament,
  openTournamentFinals,
} from './tournament.ts'
import { fieldName, requireString, type AppSyncEvent } from './identity.ts'
import {
  logJeopardyEvent,
  metricAuthDenied,
} from './observability.ts'

const AUTH_DENIAL_CODES = new Set([
  'FORBIDDEN',
  'NOT_ON_ROSTER',
  'HOST_CANNOT_PLAY',
])

function sessionIdFromArgs(args: Record<string, unknown>): string | undefined {
  const raw = args.sessionId
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined
}

function fail(
  error: unknown,
  action: string,
  args: Record<string, unknown>,
): never {
  if (error instanceof JeopardyError) {
    if (AUTH_DENIAL_CODES.has(error.code)) {
      metricAuthDenied()
      logJeopardyEvent({
        action,
        outcome: error.code,
        sessionId: sessionIdFromArgs(args),
      })
    }
    throw new Error(
      error.message && error.message !== error.code
        ? `${error.code}:${error.message}`
        : error.code,
    )
  }
  throw error
}

export const handler = async (event: AppSyncEvent) => {
  const name = fieldName(event)
  const args = event.arguments ?? {}
  const identity = normalizeBankIdentity(
    event.identity as BankIdentity | null | undefined,
  )
  try {
    switch (name) {
      case 'createJeopardySession':
        return await createJeopardySession(identity, requireString(args, 'cert'))
      case 'joinJeopardySession':
        return await joinJeopardySession(
          identity,
          requireString(args, 'joinCode'),
          typeof args.displayName === 'string' ? args.displayName : undefined,
        )
      case 'getJeopardyDomainBoard':
        return await getJeopardyDomainBoard(
          identity,
          requireString(args, 'sessionId'),
        )
      case 'setJeopardyRoundSetup':
        return await setJeopardyRoundSetup(identity, args)
      case 'advanceJeopardySession':
        return await advanceJeopardySession(identity, args)
      case 'submitJeopardyAnswer':
        return await submitJeopardyAnswer(identity, args)
      case 'getJeopardyState':
        return await getJeopardyState(identity, requireString(args, 'sessionId'))
      case 'getJeopardyMissedReview':
        return await getJeopardyMissedReview(
          identity,
          requireString(args, 'sessionId'),
        )
      case 'renameJeopardyParticipant':
        return await renameJeopardyParticipant(identity, args)
      case 'configureJeopardyTimer':
        return await configureJeopardyTimer(identity, args)
      case 'flagJeopardyQuestion':
        return await flagJeopardyQuestion(identity, args)
      case 'createJeopardyTournament':
        return await createJeopardyTournament(identity, args)
      case 'createTournamentRoom':
        return await createTournamentRoom(identity, args)
      case 'claimTournamentRoom':
        return await claimTournamentRoom(identity, args)
      case 'getJeopardyTournament':
        return await getJeopardyTournament(
          identity,
          requireString(args, 'tournamentId'),
        )
      case 'computeTournamentQualifiers':
        return await computeTournamentQualifiers(
          identity,
          requireString(args, 'tournamentId'),
        )
      case 'closeTournamentHeats':
        return await closeTournamentHeats(
          identity,
          requireString(args, 'tournamentId'),
        )
      case 'openTournamentFinals':
        return await openTournamentFinals(
          identity,
          requireString(args, 'tournamentId'),
        )
      default:
        throw new Error(`Unknown field ${name}`)
    }
  } catch (error) {
    fail(error, name, args)
  }
}