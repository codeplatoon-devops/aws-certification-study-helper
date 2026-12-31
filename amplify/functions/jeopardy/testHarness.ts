import type { BankIdentity } from '../../../shared/bankReview.ts'
import type { StoredBankItem } from '../../../shared/bankReview.ts'
import { openRoundSnapshot } from '../../../shared/jeopardy/keySnapshot.ts'
import {
  MemoryJeopardyBackend,
  installMemoryJeopardyBackend,
} from './memoryBackend.ts'
import type { ParticipantRow, RoundRow, SessionRow } from './sessionModel.ts'

export function hostIdentity(sub = 'host-sub'): BankIdentity {
  return { sub, groups: ['bank-reviewers'] }
}

export function studentIdentity(sub: string): BankIdentity {
  return { sub, username: sub, groups: [] }
}

export function seedStudentProfile(
  mem: MemoryJeopardyBackend,
  owner: string,
  preferredName: string,
): void {
  mem.studentProfiles.set(owner, {
    owner,
    preferredName,
    updatedAt: new Date().toISOString(),
  })
}

const TEST_ENV: Record<string, string> = {
  BANK_ITEM_TABLE_NAME: 'BankItem-test',
  JEOPARDY_SESSION_TABLE_NAME: 'JeopardySession-test',
  JEOPARDY_JOIN_CODE_TABLE_NAME: 'JeopardyJoinCode-test',
  JEOPARDY_PARTICIPANT_TABLE_NAME: 'JeopardyParticipant-test',
  JEOPARDY_ROUND_TABLE_NAME: 'JeopardyRound-test',
  JEOPARDY_SUBMISSION_TABLE_NAME: 'JeopardySubmission-test',
  JEOPARDY_TOURNAMENT_TABLE_NAME: 'JeopardyTournament-test',
  JEOPARDY_TOURNAMENT_ENTRY_TABLE_NAME: 'JeopardyTournamentEntry-test',
  JEOPARDY_SESSION_TOURNAMENT_INDEX_NAME: 'jeopardySessionsByTournamentId',
  STUDENT_PROFILE_TABLE_NAME: 'StudentProfile-test',
}

export async function withMemory<T>(
  run: (mem: MemoryJeopardyBackend) => Promise<T> | T,
): Promise<T> {
  const mem = new MemoryJeopardyBackend()
  const saved: Record<string, string | undefined> = {}
  for (const [key, value] of Object.entries(TEST_ENV)) {
    saved[key] = process.env[key]
    process.env[key] = value
  }
  installMemoryJeopardyBackend(mem)
  try {
    return await run(mem)
  } finally {
    installMemoryJeopardyBackend(null)
    for (const key of Object.keys(TEST_ENV)) {
      if (saved[key] === undefined) delete process.env[key]
      else process.env[key] = saved[key]
    }
  }
}

export function seedLobbySession(
  mem: MemoryJeopardyBackend,
  overrides: Partial<SessionRow> = {},
): SessionRow {
  const session: SessionRow = {
    id: 'session-1',
    joinCode: 'ABCDEF',
    hostSub: 'host-sub',
    cert: 'clf',
    status: 'lobby',
    phase: 'lobby',
    stateVersion: 0,
    createdAt: new Date().toISOString(),
    usedBankItemIdsJson: '[]',
    ...overrides,
  }
  mem.sessions.set(session.id, session)
  mem.joinCodes.set(session.joinCode!, {
    joinCode: session.joinCode!,
    sessionId: session.id,
    createdAt: session.createdAt,
  })
  return session
}

export function seedParticipant(
  mem: MemoryJeopardyBackend,
  row: Omit<ParticipantRow, 'joinedAt'> & { joinedAt?: string },
): ParticipantRow {
  const participant: ParticipantRow = {
    joinedAt: new Date().toISOString(),
    ...row,
  }
  mem.participants.set(
    mem.participantKey(participant.sessionId, participant.studentSub),
    participant,
  )
  return participant
}

export function seedValidBank(
  mem: MemoryJeopardyBackend,
  item: StoredBankItem,
): void {
  mem.bankRows.set(item.id, {
    id: item.id,
    cert: item.cert,
    stem: item.stem,
    status: item.status ?? 'valid',
    optionsJson: JSON.stringify(item.options),
    correctIndexesJson: JSON.stringify(item.correctIndexes),
    explanationsJson: JSON.stringify(item.explanations),
    tagsJson: JSON.stringify(item.tags ?? []),
    domainNumber: item.domainNumber,
    currencyQuarantined: item.currencyQuarantined === true,
  })
}

export function seedDiscussTiebreakerRound(
  mem: MemoryJeopardyBackend,
  session: SessionRow,
  item: StoredBankItem,
  eligibleSubs: string[],
): RoundRow {
  const { questionJson, keyJson } = openRoundSnapshot(item, () => 0.5)
  const round: RoundRow = {
    sessionId: session.id,
    roundNumber: session.currentRound ?? 1,
    pointValue: 0,
    isTiebreaker: true,
    eligibleSubsJson: JSON.stringify(eligibleSubs),
    bankItemId: item.id,
    questionJson: JSON.stringify(questionJson),
    keyJson: JSON.stringify(keyJson),
    phase: 'discuss',
    openedAt: new Date().toISOString(),
    lockedAt: new Date().toISOString(),
  }
  mem.rounds.set(mem.roundKey(session.id, round.roundNumber), round)
  seedValidBank(mem, item)
  return round
}