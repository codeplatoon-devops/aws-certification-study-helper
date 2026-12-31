import type { BankIdentity } from '../../../shared/bankReview.ts'
import {
  isSessionHost,
  parseSubList,
} from '../../../shared/jeopardy/auth.ts'
import type { AdvanceAction } from '../../../shared/jeopardy/constants.ts'
import {
  DISPLAY_NAME_MAX,
  UNTAGGED_DOMAIN_NUMBER,
} from '../../../shared/jeopardy/constants.ts'
import { capDisplayName } from '../../../shared/jeopardy/displayNames.ts'
import { isConditionalCheckFailed } from '../../../shared/jeopardy/dynamoErrors.ts'
import { mainRoundPlayAllowed } from '../../../shared/jeopardy/sessionRules.ts'
import { JeopardyError } from '../../../shared/jeopardy/errors.ts'
import {
  gradeJeopardySubmission,
  parseAnswerIndexes,
  validateSubmittedIndexes,
} from '../../../shared/jeopardy/graderBridge.ts'
import { openRoundSnapshot } from '../../../shared/jeopardy/keySnapshot.ts'
import {
  mainRoundRevealOutcome,
  tiebreakerRevealOutcome,
  voidRoundParticipantPatch,
} from '../../../shared/jeopardy/scoring.ts'
import { resolveRoundClueValue, tierClueDollars } from '../../../shared/jeopardy/clueValue.ts'
import { tallyVoteCounts } from '../../../shared/jeopardy/voteCounts.ts'
import { cellRandom } from '../../../shared/jeopardy/deckSeed.ts'
import { coHosts, finalistSubs, parseKeyJson, parseQuestionJson, roomRole, tiebreakSubs, usedBankIds, winnerSubs, type ParticipantRow, type RoundRow, type SessionRow } from './sessionModel.ts'
import { isFinalsSpectator } from './tournament.ts'
import { liveAccuracyForParticipant } from './tournamentHeatStats.ts'
import {
  buildDomainBoard,
  loadValidBankItems,
  pickAnyUnusedBank,
  pickBankForDomain,
  pickMirroredBankForCell,
} from './domainBoard.ts'
import { domainAllowed } from './bankHelpers.ts'
import { toStoredBank } from './bankHelpers.ts'
import { sessionEvent } from './events.ts'
import {
  getParticipant,
  getRound,
  getSession,
  getSubmission,
  joinCodeTableName,
  getBankRow,
  updateBankRow,
  listParticipants,
  listRounds,
  participantTableName,
  querySubmissionsForRound,
  querySubmissionsForStudent,
  roundTableName,
  sessionTableName,
  submissionKeys,
  submissionTableName,
  transact,
  getTournament,
  tournamentTableName,
  updateParticipantSeen,
} from './repo.ts'
import { tiebreakSubsAfterReveal } from '../../../shared/jeopardy/tiebreakResolve.ts'
import {
  appendJeopardyFlagToNotes,
  parseReviewFlagJson,
} from '../../../shared/jeopardy/bankFlag.ts'
import {
  boardCellKey,
  boardHasPickableCell,
  isCellPickable,
  jeopardyBoardColumns,
  playedBoardCellKeysFromRounds,
} from '../../../shared/jeopardy/boardGrid.ts'
import {
  clampJeopardyTimerDurationSec,
  computeRoundEndsAt,
  isPastRoundDeadline,
  isRoundTimerPaused,
  normalizeJeopardyTimerEnabled,
  sessionTimerConfig,
} from '../../../shared/jeopardy/timer.ts'
import { logTimer, logTimerFailure } from '../../../shared/jeopardy/timerLog.ts'
import {
  assertOnRoster,
  assertSessionExists,
  assertSessionFound,
  requireInt,
  requireJeopardyHost,
  requireString,
  requireSub,
} from './identity.ts'
import { logJeopardyEvent, metricMidGameVoid } from './observability.ts'

function requireHost(
  identity: BankIdentity | null | undefined,
  session: SessionRow,
): string {
  return requireJeopardyHost(identity, session, coHosts(session))
}

function bumpSession(
  session: SessionRow,
  patch: Partial<SessionRow>,
  expectedVersion: number,
): SessionRow {
  return { ...session, ...patch, stateVersion: expectedVersion + 1 }
}

function requireTierIndex(args: Record<string, unknown>, field = 'tierIndex'): number {
  const raw = args[field]
  if (raw === undefined) throw new Error('tierIndex is required (0–4)')
  const value = requireInt(args, field)
  if (value < 0 || value > 4) throw new Error('tierIndex must be 0–4')
  return value
}

function validateMainRoundDomainSetup(
  session: SessionRow,
  domainNumber: number,
): number {
  if (domainNumber === UNTAGGED_DOMAIN_NUMBER) {
    throw new JeopardyError('FORBIDDEN', 'Untagged domain columns are not available')
  }
  if (!domainAllowed(session.cert, domainNumber)) {
    throw new Error('Invalid domain')
  }
  return domainNumber
}

async function playedCellKeySet(session: SessionRow): Promise<Set<string>> {
  const rounds = await listRounds(session.id)
  return new Set(playedBoardCellKeysFromRounds(rounds))
}

async function assertCellPickable(
  session: SessionRow,
  domainKey: number,
  tierIndex: number,
): Promise<void> {
  const board = await buildDomainBoard(session)
  const entry = board.find((row) => row.domainNumber === domainKey)
  if (!entry) throw new Error('Invalid domain')
  const played = await playedCellKeySet(session)
  if (played.has(boardCellKey(domainKey, tierIndex))) {
    throw new Error('That clue was already played')
  }
  if (!isCellPickable(entry.remaining, tierIndex, false)) {
    throw new Error('No questions remain for that value in that domain')
  }
}

function assertPendingMainRoundSetup(
  session: SessionRow,
  domainNumber: number,
  tierIndex: number,
  pointValue: number,
) {
  if (!session.pendingRoundSetupAt) {
    throw new Error('Pick a domain on the board before opening a round')
  }
  if (session.pendingDomainNumber !== domainNumber) {
    throw new Error('Board selection does not match pending setup')
  }
  if ((session.pendingTierIndex ?? 0) !== tierIndex) {
    throw new Error('Board selection does not match pending setup')
  }
  if ((session.pendingPointValue ?? 1) !== pointValue) {
    throw new Error('Point value does not match pending setup')
  }
}

export async function getJeopardyDomainBoard(
  identity: BankIdentity | null | undefined,
  sessionId: string,
) {
  const session = await getSession(sessionId)
  assertSessionFound(session)
  requireHost(identity, session!)
  const board = await buildDomainBoard(session!)
  const playedCellKeys = playedBoardCellKeysFromRounds(await listRounds(sessionId))
  return { sessionId, cert: session!.cert, domains: board, playedCellKeys }
}

export async function setJeopardyRoundSetup(
  identity: BankIdentity | null | undefined,
  args: Record<string, unknown>,
) {
  const sessionId = requireString(args, 'sessionId')
  const domainNumber = requireInt(args, 'domainNumber')
  const tierIndex = requireTierIndex(args)
  const expected = requireInt(args, 'expectedStateVersion')
  const pointValue = requireInt(args, 'pointValue') === 2 ? 2 : 1
  const session = await getSession(sessionId)
  assertSessionFound(session)
  requireHost(identity, session!)
  if (session!.status === 'tiebreak') {
    throw new Error('Domain setup is disabled during a tiebreaker')
  }
  if (!mainRoundPlayAllowed(session!)) {
    throw new JeopardyError('FORBIDDEN', 'Resolve the tie before starting a main round')
  }
  if (session!.phase !== 'setup') {
    throw new Error('Round setup is only allowed in the setup phase')
  }
  const domainKey = validateMainRoundDomainSetup(session!, domainNumber)
  await assertCellPickable(session!, domainKey, tierIndex)
  const setupAt = new Date().toISOString()
  const next = bumpSession(
    session!,
    {
      pendingDomainNumber: domainKey,
      pendingTierIndex: tierIndex,
      pendingPointValue: pointValue,
      pendingRoundSetupAt: setupAt,
    },
    expected,
  )
  await transact({
    TransactItems: [
      {
        Update: {
          TableName: sessionTableName(),
          Key: { id: sessionId },
          UpdateExpression:
            'SET pendingDomainNumber = :domain, pendingTierIndex = :tier, pendingPointValue = :pv, pendingRoundSetupAt = :setupAt, stateVersion = :next',
          ConditionExpression:
            '#phase = :setup AND stateVersion = :expected AND #status <> :finished',
          ExpressionAttributeNames: { '#phase': 'phase', '#status': 'status' },
          ExpressionAttributeValues: {
            ':domain': domainKey,
            ':tier': tierIndex,
            ':pv': pointValue,
            ':setupAt': setupAt,
            ':next': next.stateVersion,
            ':setup': 'setup',
            ':expected': expected,
            ':finished': 'finished',
          },
        },
      },
    ],
  })
  return sessionEvent(next, 'round_setup')
}

export async function configureJeopardyTimer(
  identity: BankIdentity | null | undefined,
  args: Record<string, unknown>,
) {
  const sessionId = requireString(args, 'sessionId')
  const expected = requireInt(args, 'expectedStateVersion')
  logTimer('info', 'configureJeopardyTimer', 'received', {
    sessionId,
    expectedStateVersion: expected,
    timerEnabled:
      typeof args.timerEnabled === 'boolean' ? args.timerEnabled : undefined,
    timerDurationSec:
      typeof args.timerDurationSec === 'number' ? args.timerDurationSec : undefined,
  })
  try {
    const session = await getSession(sessionId)
    assertSessionFound(session)
    requireHost(identity, session!)
    if (session!.phase !== 'lobby' && session!.phase !== 'setup') {
      throw new Error('Timer settings can only change in the lobby or between rounds')
    }
    if (session!.status === 'finished') {
      throw new JeopardyError('SESSION_FINISHED')
    }
    const timerEnabled =
      args.timerEnabled === undefined
        ? sessionTimerConfig(session!).timerEnabled
        : normalizeJeopardyTimerEnabled(args.timerEnabled)
    const durationRaw =
      args.timerDurationSec === undefined
        ? sessionTimerConfig(session!).timerDurationSec
        : clampJeopardyTimerDurationSec(requireInt(args, 'timerDurationSec'))
    const next = bumpSession(
      session!,
      { timerEnabled, timerDurationSec: durationRaw },
      expected,
    )
    await transact({
      TransactItems: [
        {
          Update: {
            TableName: sessionTableName(),
            Key: { id: sessionId },
            UpdateExpression:
              'SET timerEnabled = :enabled, timerDurationSec = :dur, stateVersion = :next',
            ConditionExpression: 'stateVersion = :expected',
            ExpressionAttributeValues: {
              ':enabled': timerEnabled,
              ':dur': durationRaw,
              ':next': next.stateVersion,
              ':expected': expected,
            },
          },
        },
      ],
    })
    logTimer('info', 'configureJeopardyTimer', 'saved', {
      sessionId,
      timerEnabled,
      timerDurationSec: durationRaw,
      expectedStateVersion: expected,
    })
    logJeopardyEvent({
      action: 'configureJeopardyTimer',
      outcome: 'saved',
      sessionId,
    })
    return sessionEvent(next, 'timer_configured')
  } catch (err) {
    logTimerFailure('configureJeopardyTimer', err, {
      sessionId,
      expectedStateVersion: expected,
    })
    logJeopardyEvent({
      action: 'configureJeopardyTimer',
      outcome: 'failed',
      sessionId,
    })
    throw err
  }
}

export async function flagJeopardyQuestion(
  identity: BankIdentity | null | undefined,
  args: Record<string, unknown>,
) {
  const sessionId = requireString(args, 'sessionId')
  const expected = requireInt(args, 'expectedStateVersion')
  const noteRaw = typeof args.note === 'string' ? args.note.trim() : ''
  const note = noteRaw.slice(0, 500) || 'Flagged during Jeopardy'
  const session = await getSession(sessionId)
  assertSessionFound(session)
  const hostSub = requireHost(identity, session!)
  const phase = session!.phase
  if (phase !== 'open' && phase !== 'discuss' && phase !== 'reveal') {
    throw new Error('Flag is only available during an active question')
  }
  const roundNumber = session!.currentRound ?? 0
  const round = await getRound(sessionId, roundNumber)
  if (!round?.bankItemId) throw new Error('No question to flag')
  const question = parseQuestionJson(round.questionJson)
  const flag = {
    note,
    flaggedAt: new Date().toISOString(),
    flaggedBy: hostSub,
    sessionId,
    roundNumber,
    bankItemId: round.bankItemId,
    ...(question?.permanentLabel ? { permanentLabel: question.permanentLabel } : {}),
  }
  const next = bumpSession(session!, {}, expected)
  const flagJson = JSON.stringify(flag)
  await transact({
    TransactItems: [
      {
        Update: {
          TableName: roundTableName(),
          Key: { sessionId, roundNumber },
          UpdateExpression: 'SET reviewFlagJson = :flag',
          ConditionExpression: 'attribute_exists(roundNumber)',
          ExpressionAttributeValues: { ':flag': flagJson },
        },
      },
      {
        Update: {
          TableName: sessionTableName(),
          Key: { id: sessionId },
          UpdateExpression: 'SET stateVersion = :next',
          ConditionExpression: 'stateVersion = :expected',
          ExpressionAttributeValues: {
            ':next': next.stateVersion,
            ':expected': expected,
          },
        },
      },
    ],
  })
  if (phase === 'reveal' && !round.voided) {
    try {
      await applyReviewFlagToBankItem({ ...round, reviewFlagJson: flagJson })
    } catch (error) {
      console.error('jeopardy bank review flag failed after reveal-phase flag', {
        bankItemId: round.bankItemId,
        message: error instanceof Error ? error.message : String(error),
      })
    }
  }
  return sessionEvent(next, 'question_flagged')
}

async function applyReviewFlagToBankItem(round: RoundRow): Promise<void> {
  const flag = parseReviewFlagJson(round.reviewFlagJson)
  if (!flag || !round.bankItemId) return
  const bankRow = await getBankRow(round.bankItemId)
  const stored = bankRow ? toStoredBank(bankRow) : null
  if (!stored) return
  const notes = appendJeopardyFlagToNotes(stored.notes, flag)
  await updateBankRow(round.bankItemId, {
    status: 'needs_edit',
    notes,
    reviewedBy: flag.flaggedBy,
    updatedAt: flag.flaggedAt,
  })
}

async function eligibleSubsForRound(
  session: SessionRow,
  round: RoundRow | null,
): Promise<string[] | null> {
  if (!round?.isTiebreaker) return null
  return parseSubList(round.eligibleSubsJson)
}

export async function advanceJeopardySession(
  identity: BankIdentity | null | undefined,
  args: Record<string, unknown>,
) {
  const sessionId = requireString(args, 'sessionId')
  const action = requireString(args, 'action') as AdvanceAction
  const expected = requireInt(args, 'expectedStateVersion')
  const session = await getSession(sessionId)
  assertSessionFound(session)
  requireHost(identity, session!)
  switch (action) {
    case 'start':
      return startGame(session!, expected)
    case 'open':
      return openRound(session!, expected)
    case 'openMainRound':
      return openMainRound(session!, expected, args)
    case 'lock':
      return lockAnswers(session!, expected)
    case 'reveal':
      return revealRound(session!, expected)
    case 'next':
      return nextRound(session!, expected)
    case 'endGame':
      return endGame(session!, expected)
    case 'startTiebreaker':
      return startTiebreaker(session!, expected)
    case 'declareCoWinners':
      return declareCoWinners(session!, expected)
    case 'startTimer':
      return startRoundTimer(session!, expected)
    default:
      throw new Error(`Unknown action ${action}`)
  }
}

async function startGame(session: SessionRow, expected: number) {
  if (session.phase !== 'lobby') throw new Error('Start is only allowed in the lobby')
  const roster = await listParticipants(session.id)
  const now = new Date().toISOString()
  const next = bumpSession(
    session,
    {
      phase: 'setup',
      status: 'active',
      rosterLockedAt: now,
      currentRound: 0,
    },
    expected,
  )
  await transact({
    TransactItems: [
      {
        Update: {
          TableName: sessionTableName(),
          Key: { id: session.id },
          UpdateExpression:
            'SET #phase = :setup, #status = :active, rosterLockedAt = :now, currentRound = :zero, stateVersion = :next',
          ConditionExpression: '#phase = :lobby AND stateVersion = :expected',
          ExpressionAttributeNames: { '#phase': 'phase', '#status': 'status' },
          ExpressionAttributeValues: {
            ':setup': 'setup',
            ':active': 'active',
            ':now': now,
            ':zero': 0,
            ':next': next.stateVersion,
            ':lobby': 'lobby',
            ':expected': expected,
          },
        },
      },
    ],
  })
  return sessionEvent(next, 'game_started')
}

async function openMainRound(
  session: SessionRow,
  expected: number,
  args: Record<string, unknown>,
) {
  if (session.phase !== 'setup') throw new Error('Open requires setup phase')
  if (session.status === 'tiebreak') {
    throw new Error('Use open action for tiebreaker rounds')
  }
  if (!mainRoundPlayAllowed(session)) {
    throw new JeopardyError('FORBIDDEN', 'Resolve the tie before opening a main round')
  }
  const domainKey = validateMainRoundDomainSetup(
    session,
    requireInt(args, 'domainNumber'),
  )
  const tierIndex = requireTierIndex(args)
  const pointValue = requireInt(args, 'pointValue') === 2 ? 2 : 1
  assertPendingSetupMatches(session, domainKey, tierIndex, pointValue)
  await assertCellPickable(session, domainKey, tierIndex)
  assertPendingMainRoundSetup(session, domainKey, tierIndex, pointValue)
  return persistOpenRound(session, expected, {
    isTiebreaker: false,
    domainPick: domainKey,
    pointValue,
    tierIndex,
    requirePendingSetup: true,
  })
}

function assertPendingSetupMatches(
  session: SessionRow,
  domainKey: number,
  tierIndex: number,
  pointValue: number,
) {
  if (!session.pendingRoundSetupAt) {
    throw new Error('Pick a domain on the board before opening a round')
  }
  if (session.pendingDomainNumber !== domainKey) {
    throw new Error('Board selection changed — pick a tile again before opening')
  }
  if (session.pendingTierIndex !== tierIndex) {
    throw new Error('Board selection changed — pick a tile again before opening')
  }
  if ((session.pendingPointValue ?? 1) !== pointValue) {
    throw new Error(
      'Point value changed — update Double Jeopardy and wait for save, or pick a tile again',
    )
  }
}

async function openRound(session: SessionRow, expected: number) {
  if (session.phase !== 'setup') throw new Error('Open requires setup phase')
  const isTiebreaker = session.status === 'tiebreak'
  if (!isTiebreaker && !mainRoundPlayAllowed(session)) {
    throw new JeopardyError('FORBIDDEN', 'Resolve the tie before opening a main round')
  }
  if (!isTiebreaker && !session.pendingRoundSetupAt) {
    throw new Error('Pick a domain on the board before opening a round')
  }
  const domainNumber = session.pendingDomainNumber
  const tierIndex = session.pendingTierIndex ?? 0
  const pointValue = isTiebreaker ? 0 : (session.pendingPointValue ?? 1)
  return persistOpenRound(session, expected, {
    isTiebreaker,
    domainPick: isTiebreaker ? null : (domainNumber ?? null),
    pointValue,
    tierIndex: isTiebreaker ? 0 : tierIndex,
    requirePendingSetup: !isTiebreaker,
  })
}

async function persistOpenRound(
  session: SessionRow,
  expected: number,
  setup: {
    isTiebreaker: boolean
    domainPick: number | null
    pointValue: number
    tierIndex: number
    requirePendingSetup: boolean
  },
) {
  const roundNumber = (session.currentRound ?? 0) + 1
  const items = await loadValidBankItems(session)
  const useMirrored =
    session.deckMode !== 'distinct' && Boolean(session.deckSeed?.trim())
  const mirroredRng =
    useMirrored && !setup.isTiebreaker
      ? cellRandom(
          session.deckSeed!,
          setup.domainPick,
          setup.tierIndex,
          setup.pointValue,
        )
      : Math.random
  const used = new Set(usedBankIds(session))
  const bankItem = setup.isTiebreaker
    ? pickAnyUnusedBank(session, items, Math.random)
    : useMirrored
      ? pickMirroredBankForCell(
          items,
          session.cert,
          session.deckSeed!,
          setup.domainPick,
          setup.tierIndex,
          setup.pointValue,
          used,
        )
      : pickBankForDomain(session, items, setup.domainPick, Math.random)
  if (!bankItem) throw new Error('No question available')
  const { questionJson, keyJson } = openRoundSnapshot(bankItem, mirroredRng)
  const usedList = [...usedBankIds(session), bankItem.id]
  const eligible = setup.isTiebreaker ? tiebreakSubs(session) : undefined
  const now = new Date().toISOString()
  const clueValue = setup.isTiebreaker
    ? 0
    : tierClueDollars(setup.tierIndex, setup.pointValue === 2)
  const round: RoundRow = {
    sessionId: session.id,
    roundNumber,
    domainNumber: bankItem.domainNumber ?? undefined,
    boardDomainNumber: setup.isTiebreaker ? undefined : setup.domainPick ?? undefined,
    tierIndex: setup.isTiebreaker ? undefined : setup.tierIndex,
    pointValue: setup.isTiebreaker ? 0 : setup.pointValue,
    clueValue: setup.isTiebreaker ? undefined : clueValue,
    isTiebreaker: setup.isTiebreaker,
    eligibleSubsJson: eligible ? JSON.stringify(eligible) : undefined,
    bankItemId: bankItem.id,
    questionJson: JSON.stringify(questionJson),
    keyJson: JSON.stringify(keyJson),
    phase: 'open',
    openedAt: now,
  }
  const next = bumpSession(
    session,
    {
      phase: 'open',
      currentRound: roundNumber,
      usedBankItemIdsJson: JSON.stringify(usedList),
      pendingRoundSetupAt: undefined,
    },
    expected,
  )
  const openCondition = setup.isTiebreaker
    ? '#phase = :setup AND stateVersion = :expected'
    : setup.requirePendingSetup
      ? '#phase = :setup AND stateVersion = :expected AND attribute_exists(pendingRoundSetupAt)'
      : '#phase = :setup AND stateVersion = :expected'
  const sessionUpdate = setup.isTiebreaker
    ? 'SET #phase = :open, currentRound = :round, usedBankItemIdsJson = :used, stateVersion = :next REMOVE pendingRoundSetupAt'
    : 'SET #phase = :open, currentRound = :round, usedBankItemIdsJson = :used, stateVersion = :next REMOVE pendingRoundSetupAt, pendingDomainNumber, pendingTierIndex, pendingPointValue'
  await transact({
    TransactItems: [
      {
        Update: {
          TableName: sessionTableName(),
          Key: { id: session.id },
          UpdateExpression: sessionUpdate,
          ConditionExpression: openCondition,
          ExpressionAttributeNames: { '#phase': 'phase' },
          ExpressionAttributeValues: {
            ':open': 'open',
            ':round': roundNumber,
            ':used': JSON.stringify(usedList),
            ':next': next.stateVersion,
            ':setup': 'setup',
            ':expected': expected,
          },
        },
      },
      {
        Put: {
          TableName: roundTableName(),
          Item: round,
          ConditionExpression: 'attribute_not_exists(roundNumber)',
        },
      },
    ],
  })
  return sessionEvent(next, 'round_opened')
}

async function startRoundTimer(session: SessionRow, expected: number) {
  logTimer('info', 'startRoundTimer', 'received', {
    sessionId: session.id,
    roundNumber: session.currentRound ?? 0,
    expectedStateVersion: expected,
  })
  try {
    if (session.phase !== 'open') {
      throw new Error('Start timer is only allowed while a clue is open')
    }
    const roundNumber = session.currentRound ?? 0
    const round = await getRound(session.id, roundNumber)
    if (!round || round.phase !== 'open') throw new Error('Round not open')
    const timer = sessionTimerConfig(session)
    if (!timer.timerEnabled || timer.timerDurationSec <= 0) {
      throw new Error('Timer is disabled for this session')
    }
    if (round.roundEndsAt) {
      logTimer('info', 'startRoundTimer', 'already_started', {
        sessionId: session.id,
        roundNumber,
        timerDurationSec: timer.timerDurationSec,
        input: round.roundEndsAt,
      })
      return sessionEvent(session, 'timer_started')
    }
    const now = new Date().toISOString()
    const roundEndsAt = computeRoundEndsAt(now, timer.timerDurationSec)
    const next = bumpSession(session, {}, expected)
    await transact({
      TransactItems: [
        {
          Update: {
            TableName: sessionTableName(),
            Key: { id: session.id },
            UpdateExpression: 'SET stateVersion = :next',
            ConditionExpression: '#phase = :open AND stateVersion = :expected',
            ExpressionAttributeNames: { '#phase': 'phase' },
            ExpressionAttributeValues: {
              ':open': 'open',
              ':next': next.stateVersion,
              ':expected': expected,
            },
          },
        },
        {
          Update: {
            TableName: roundTableName(),
            Key: { sessionId: session.id, roundNumber },
            UpdateExpression: 'SET roundEndsAt = :ends',
            ConditionExpression: '#phase = :open AND attribute_not_exists(roundEndsAt)',
            ExpressionAttributeNames: { '#phase': 'phase' },
            ExpressionAttributeValues: {
              ':open': 'open',
              ':ends': roundEndsAt,
            },
          },
        },
      ],
    })
    logTimer('info', 'startRoundTimer', 'started', {
      sessionId: session.id,
      roundNumber,
      timerDurationSec: timer.timerDurationSec,
      input: roundEndsAt,
    })
    logJeopardyEvent({
      action: 'startTimer',
      outcome: 'started',
      sessionId: session.id,
      roundNumber,
    })
    return sessionEvent(next, 'timer_started')
  } catch (err) {
    logTimerFailure('startRoundTimer', err, {
      sessionId: session.id,
      roundNumber: session.currentRound ?? 0,
      expectedStateVersion: expected,
    })
    logJeopardyEvent({
      action: 'startTimer',
      outcome: 'failed',
      sessionId: session.id,
      roundNumber: session.currentRound ?? 0,
    })
    throw err
  }
}

async function persistLockedVoteCounts(
  session: SessionRow,
  round: RoundRow,
  question: { options: unknown[] },
): Promise<void> {
  const roster = await listParticipants(session.id)
  const eligible = await eligibleSubsForRound(session, round)
  const active = eligible
    ? roster.filter((row) => eligible.includes(row.studentSub))
    : roster
  const lockedSubmissions = await Promise.all(
    active.map(async (row) => {
      const sub = await getSubmission(session.id, round.roundNumber, row.studentSub)
      return sub?.answerJson
        ? { answerIndexes: parseAnswerIndexes(sub.answerJson) }
        : { answerIndexes: [] as number[] }
    }),
  )
  const voteCounts = tallyVoteCounts(lockedSubmissions, question.options.length)
  await transact({
    TransactItems: [
      {
        Update: {
          TableName: roundTableName(),
          Key: { sessionId: session.id, roundNumber: round.roundNumber },
          UpdateExpression: 'SET voteCountsJson = :votes',
          ConditionExpression: '#phase = :discuss',
          ExpressionAttributeNames: { '#phase': 'phase' },
          ExpressionAttributeValues: {
            ':votes': JSON.stringify(voteCounts),
            ':discuss': 'discuss',
          },
        },
      },
    ],
  })
}

async function lockAnswers(session: SessionRow, expected: number) {
  const latest = await getSession(session.id)
  if (!latest) throw new JeopardyError('SESSION_NOT_FOUND')
  session = latest
  const round = await getRound(session.id, session.currentRound ?? 0)
  if (!round) throw new Error('Round not open')
  const question = parseQuestionJson(round.questionJson)
  if (!question) throw new Error('Round question missing')

  let lockedSession = session
  if (session.phase === 'open') {
    if (round.phase !== 'open') throw new Error('Round not open')
    const now = new Date().toISOString()
    const next = bumpSession(session, { phase: 'discuss' }, expected)
    await transact({
      TransactItems: [
        {
          Update: {
            TableName: sessionTableName(),
            Key: { id: session.id },
            UpdateExpression: 'SET #phase = :discuss, stateVersion = :next',
            ConditionExpression: '#phase = :open AND stateVersion = :expected',
            ExpressionAttributeNames: { '#phase': 'phase' },
            ExpressionAttributeValues: {
              ':discuss': 'discuss',
              ':next': next.stateVersion,
              ':open': 'open',
              ':expected': expected,
            },
          },
        },
        {
          Update: {
            TableName: roundTableName(),
            Key: { sessionId: session.id, roundNumber: round.roundNumber },
            UpdateExpression: 'SET #phase = :discuss, lockedAt = :now',
            ConditionExpression: '#phase = :open',
            ExpressionAttributeNames: { '#phase': 'phase' },
            ExpressionAttributeValues: {
              ':discuss': 'discuss',
              ':now': now,
              ':open': 'open',
            },
          },
        },
      ],
    })
    lockedSession = next
  } else if (session.phase === 'discuss' && round.phase === 'discuss') {
    lockedSession = session
  } else if (session.phase === 'reveal' || session.phase === 'setup') {
    return sessionEvent(session, 'answers_locked')
  } else {
    throw new Error('Lock requires open phase')
  }

  await persistLockedVoteCounts(lockedSession, round, question)
  return sessionEvent(lockedSession, 'answers_locked')
}

async function revealRound(session: SessionRow, expected: number) {
  if (session.phase !== 'discuss') throw new Error('Reveal requires discuss phase')
  const roundNumber = session.currentRound ?? 0
  const round = await getRound(session.id, roundNumber)
  if (!round) throw new Error('Round missing')
  const question = parseQuestionJson(round.questionJson)
  const key = parseKeyJson(round.keyJson)
  if (!question || !key || !round.bankItemId) throw new Error('Round snapshot missing')
  const bankRow = await getBankRow(round.bankItemId)
  const stored = bankRow ? toStoredBank(bankRow) : null
  const voided = !stored || stored.status !== 'valid'
  const roster = await listParticipants(session.id)
  const eligible = await eligibleSubsForRound(session, round)
  const targets = eligible
    ? roster.filter((row) => eligible.includes(row.studentSub))
    : roster
  const now = new Date().toISOString()
  const correctSubs: string[] = []
  const transactItems: Parameters<typeof transact>[0]['TransactItems'] = [
    {
      Update: {
        TableName: roundTableName(),
        Key: { sessionId: session.id, roundNumber },
        UpdateExpression:
          'SET #phase = :reveal, voided = :voided, revealedAt = :now',
        ConditionExpression: '#phase = :discuss',
        ExpressionAttributeNames: { '#phase': 'phase' },
        ExpressionAttributeValues: {
          ':reveal': 'reveal',
          ':voided': voided,
          ':now': now,
          ':discuss': 'discuss',
        },
      },
    },
  ]
  for (const participant of targets) {
    const submission = await getSubmission(session.id, roundNumber, participant.studentSub)
    const indexes = submission?.answerJson
      ? parseAnswerIndexes(submission.answerJson)
      : []
    const submitted = indexes.length > 0
    let patch: ReturnType<typeof mainRoundRevealOutcome>
    let correct = false
    let pointsAwarded = 0
    if (voided) {
      patch = voidRoundParticipantPatch(participant)
    } else if (round.isTiebreaker) {
      correct = submitted
        ? gradeJeopardySubmission(
            question,
            key,
            session.cert,
            round.bankItemId,
            indexes,
          ).correct
        : false
      if (correct) correctSubs.push(participant.studentSub)
      patch = tiebreakerRevealOutcome(participant)
    } else {
      const graded = submitted
        ? gradeJeopardySubmission(
            question,
            key,
            session.cert,
            round.bankItemId,
            indexes,
          )
        : { correct: false }
      correct = graded.correct
      patch = mainRoundRevealOutcome({
        correct,
        submitted,
        clueValue: resolveRoundClueValue({
          clueValue: round.clueValue,
          pointValue: round.pointValue,
          isTiebreaker: round.isTiebreaker,
        }),
        currentStreak: participant.currentStreak,
        bestStreak: participant.bestStreak,
      })
      pointsAwarded = patch.pointsAwarded
    }
    const score = participant.score + patch.scoreDelta
    transactItems.push({
      Update: {
        TableName: participantTableName(),
        Key: { sessionId: session.id, studentSub: participant.studentSub },
        UpdateExpression:
          'SET score = :score, currentStreak = :streak, bestStreak = :best, lastGradedRound = :round, lastRoundDelta = :delta',
        ConditionExpression:
          'attribute_not_exists(lastGradedRound) OR lastGradedRound < :round',
        ExpressionAttributeValues: {
          ':score': score,
          ':streak': patch.currentStreak,
          ':best': patch.bestStreak,
          ':round': roundNumber,
          ':delta': patch.lastRoundDelta,
        },
      },
    })
    const keys = submissionKeys(session.id, roundNumber, participant.studentSub)
    transactItems.push({
      Put: {
        TableName: submissionTableName(),
        Item: {
          ...keys,
          answerJson: submission?.answerJson ?? '[]',
          submittedAt: submission?.submittedAt,
          correct,
          pointsAwarded,
          credited: !voided && correct && pointsAwarded > 0,
        },
      },
    })
  }
  let sessionPatch: Partial<SessionRow> = { phase: 'reveal' }
  let eventType = voided ? 'round_voided' : 'round_revealed'
  if (voided) {
    metricMidGameVoid()
    logJeopardyEvent({
      action: 'reveal',
      outcome: 'round_voided',
      sessionId: session.id,
      roundNumber,
    })
  }
  let deleteJoinCode = false
  if (round.isTiebreaker && !voided) {
    const eligible = (await eligibleSubsForRound(session, round)) ?? []
    const resolved = tiebreakSubsAfterReveal(eligible, correctSubs)
    sessionPatch = {
      phase: 'reveal',
      status: 'tiebreak',
      tiebreakChoicePending: false,
    }
    if (resolved.soleWinner) {
      sessionPatch.winnerSubsJson = JSON.stringify([resolved.soleWinner])
      sessionPatch.tiebreakSubsJson = undefined
      eventType = 'tiebreaker_won'
    } else {
      sessionPatch.tiebreakSubsJson = JSON.stringify(resolved.remaining)
      eventType = 'tiebreaker_continue'
    }
  }
  const nextVersion = expected + 1
  const next = bumpSession(session, sessionPatch, expected)
  let sessionUpdate =
    'SET #phase = :phase, stateVersion = :next'
  const sessionValues: Record<string, unknown> = {
    ':phase': next.phase,
    ':next': nextVersion,
    ':discuss': 'discuss',
    ':expected': expected,
  }
  const sessionNames: Record<string, string> = { '#phase': 'phase' }
  if (round.isTiebreaker && !voided && sessionPatch.winnerSubsJson) {
    sessionNames['#status'] = 'status'
    sessionUpdate =
      'SET #phase = :reveal, #status = :status, winnerSubsJson = :winners, stateVersion = :next REMOVE tiebreakSubsJson, tiebreakChoicePending'
    delete sessionValues[':phase']
    sessionValues[':reveal'] = 'reveal'
    sessionValues[':status'] = 'tiebreak'
    sessionValues[':winners'] = next.winnerSubsJson
  } else if (round.isTiebreaker && !voided) {
    sessionNames['#status'] = 'status'
    sessionUpdate =
      'SET #phase = :reveal, #status = :status, tiebreakSubsJson = :subs, stateVersion = :next REMOVE tiebreakChoicePending'
    delete sessionValues[':phase']
    sessionValues[':reveal'] = 'reveal'
    sessionValues[':status'] = 'tiebreak'
    sessionValues[':subs'] = next.tiebreakSubsJson
  }
  transactItems.unshift({
    Update: {
      TableName: sessionTableName(),
      Key: { id: session.id },
      UpdateExpression: sessionUpdate,
      ConditionExpression: '#phase = :discuss AND stateVersion = :expected',
      ExpressionAttributeNames: sessionNames,
      ExpressionAttributeValues: sessionValues,
    },
  })
  if (deleteJoinCode && session.joinCode) {
    transactItems.push({
      Delete: {
        TableName: joinCodeTableName(),
        Key: { joinCode: session.joinCode },
      },
    })
  }
  await transact({ TransactItems: transactItems })
  if (!voided) {
    const freshRound = await getRound(session.id, roundNumber)
    if (freshRound?.reviewFlagJson) {
      try {
        await applyReviewFlagToBankItem(freshRound)
      } catch (error) {
        console.error('jeopardy bank review flag failed after reveal', {
          bankItemId: freshRound.bankItemId,
          message: error instanceof Error ? error.message : String(error),
        })
      }
    }
  }
  return sessionEvent(next, eventType)
}

async function nextRound(session: SessionRow, expected: number) {
  if (session.phase !== 'reveal') throw new Error('Next requires reveal phase')
  const roundNumber = session.currentRound ?? 0
  const round = await getRound(session.id, roundNumber)
  if (round?.isTiebreaker && session.winnerSubsJson) {
    const winners = winnerSubs(session)
    if (winners.length === 1) {
      return finishSession(session, expected, winners)
    }
  }
  const next = bumpSession(
    session,
    { phase: 'setup', pendingPointValue: 1 },
    expected,
  )
  await transact({
    TransactItems: [
      {
        Update: {
          TableName: sessionTableName(),
          Key: { id: session.id },
          UpdateExpression:
            'SET #phase = :setup, pendingPointValue = :one, stateVersion = :next',
          ConditionExpression: '#phase = :reveal AND stateVersion = :expected',
          ExpressionAttributeNames: { '#phase': 'phase' },
          ExpressionAttributeValues: {
            ':setup': 'setup',
            ':one': 1,
            ':next': next.stateVersion,
            ':reveal': 'reveal',
            ':expected': expected,
          },
        },
      },
    ],
  })
  return sessionEvent(next, 'next_round')
}

function topScoreSubs(participants: ParticipantRow[]): string[] {
  const max = Math.max(...participants.map((row) => row.score), 0)
  return participants.filter((row) => row.score === max).map((row) => row.studentSub)
}

async function endGame(session: SessionRow, expected: number) {
  if (session.phase !== 'reveal' && session.phase !== 'setup') {
    throw new Error('End game requires reveal or setup phase')
  }
  const crowned = winnerSubs(session)
  if (
    session.status === 'tiebreak' &&
    session.phase === 'reveal' &&
    crowned.length === 1
  ) {
    return finishSession(session, expected, crowned)
  }
  const roster = await listParticipants(session.id)
  const leaders = topScoreSubs(roster)
  if (leaders.length > 1) {
    const next = bumpSession(
      session,
      {
        phase: 'setup',
        tiebreakSubsJson: JSON.stringify(leaders),
        tiebreakChoicePending: true,
      },
      expected,
    )
    await transact({
      TransactItems: [
        {
          Update: {
            TableName: sessionTableName(),
            Key: { id: session.id },
            UpdateExpression:
              'SET tiebreakSubsJson = :subs, tiebreakChoicePending = :pending, #phase = :setup, stateVersion = :next',
            ConditionExpression: '(#phase = :reveal OR #phase = :setup) AND stateVersion = :expected',
            ExpressionAttributeNames: { '#phase': 'phase' },
            ExpressionAttributeValues: {
              ':subs': JSON.stringify(leaders),
              ':pending': true,
              ':setup': 'setup',
              ':next': next.stateVersion,
              ':reveal': 'reveal',
              ':expected': expected,
            },
          },
        },
      ],
    })
    return sessionEvent(next, 'tie_detected')
  }
  return finishSession(session, expected, leaders)
}

async function startTiebreaker(session: SessionRow, expected: number) {
  if (session.phase !== 'setup' || !session.tiebreakChoicePending) {
    throw new Error('Tiebreaker can start only while the tie choice is pending')
  }
  if (!session.tiebreakSubsJson) throw new Error('No tie to break')
  const next = bumpSession(session, { status: 'tiebreak', phase: 'setup' }, expected)
  await transact({
    TransactItems: [
      {
        Update: {
          TableName: sessionTableName(),
          Key: { id: session.id },
          UpdateExpression:
            'SET #status = :tb, #phase = :setup, stateVersion = :next REMOVE tiebreakChoicePending',
          ConditionExpression: 'attribute_exists(tiebreakSubsJson) AND stateVersion = :expected',
          ExpressionAttributeNames: { '#status': 'status', '#phase': 'phase' },
          ExpressionAttributeValues: {
            ':tb': 'tiebreak',
            ':setup': 'setup',
            ':next': next.stateVersion,
            ':expected': expected,
          },
        },
      },
    ],
  })
  return sessionEvent(next, 'tiebreaker_ready')
}

async function declareCoWinners(session: SessionRow, expected: number) {
  if (session.phase !== 'setup' || !session.tiebreakChoicePending) {
    throw new Error('Co-winners can be declared only while the tie choice is pending')
  }
  const subs = tiebreakSubs(session)
  if (subs.length < 2) throw new Error('Co-winners require a tie')
  return finishSession(session, expected, subs)
}

async function finishSession(
  session: SessionRow,
  expected: number,
  winners: string[],
) {
  const now = new Date().toISOString()
  const next = bumpSession(
    session,
    {
      status: 'finished',
      phase: 'finished',
      winnerSubsJson: JSON.stringify(winners),
      finishedAt: now,
      joinCode: undefined,
    },
    expected,
  )
  const items: Parameters<typeof transact>[0]['TransactItems'] = [
    {
      Update: {
        TableName: sessionTableName(),
        Key: { id: session.id },
        UpdateExpression:
          'SET #status = :finished, #phase = :finished, winnerSubsJson = :winners, finishedAt = :now, stateVersion = :next REMOVE joinCode, tiebreakChoicePending, tiebreakSubsJson',
        ConditionExpression: 'stateVersion = :expected',
        ExpressionAttributeNames: { '#status': 'status', '#phase': 'phase' },
        ExpressionAttributeValues: {
          ':finished': 'finished',
          ':winners': JSON.stringify(winners),
          ':now': now,
          ':next': next.stateVersion,
          ':expected': expected,
        },
      },
    },
  ]
  if (session.joinCode) {
    items.push({
      Delete: {
        TableName: joinCodeTableName(),
        Key: { joinCode: session.joinCode },
      },
    })
  }
  if (session.tournamentId && roomRole(session) === 'finals') {
    const tournament = await getTournament(session.tournamentId)
    if (tournament && tournament.status !== 'finished') {
      items.push({
        Update: {
          TableName: tournamentTableName(),
          Key: { id: session.tournamentId },
          UpdateExpression:
            'SET #status = :finished, championSubsJson = :champions, updatedAt = :now, stateVersion = stateVersion + :one',
          ConditionExpression: '#status <> :finished',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':finished': 'finished',
            ':champions': JSON.stringify(winners),
            ':now': now,
            ':one': 1,
          },
        },
      })
    }
  }
  await transact({ TransactItems: items })
  return sessionEvent(next, 'session_finished')
}

export async function submitJeopardyAnswer(
  identity: BankIdentity | null | undefined,
  args: Record<string, unknown>,
) {
  const sessionId = requireString(args, 'sessionId')
  const indexes = parseAnswerIndexes(requireString(args, 'answerIndexesJson'))
  const studentSub = requireSub(identity)
  const session = await getSession(sessionId)
  assertSessionFound(session)
  if (roomRole(session!) === 'finals') {
    if (!finalistSubs(session!).includes(studentSub)) {
      throw new JeopardyError('FORBIDDEN', 'Spectators cannot submit answers')
    }
  }
  const participant = await getParticipant(sessionId, studentSub)
  assertOnRoster(participant)
  const roundNumber = session!.currentRound ?? 0
  if (session!.phase !== 'open') {
    const existing = await getSubmission(sessionId, roundNumber, studentSub)
    throw new JeopardyError(
      'ANSWERS_LOCKED',
      existing?.answerJson ?? '[]',
    )
  }
  const round = await getRound(sessionId, roundNumber)
  if (!round || round.phase !== 'open') {
    const existing = await getSubmission(sessionId, roundNumber, studentSub)
    throw new JeopardyError('ANSWERS_LOCKED', existing?.answerJson ?? '[]')
  }
  const timer = sessionTimerConfig(session!)
  if (
    isRoundTimerPaused(timer.timerEnabled, timer.timerDurationSec, round.roundEndsAt)
  ) {
    logTimer('warn', 'submitJeopardyAnswer', 'timer_not_started', {
      sessionId,
      roundNumber,
      timerEnabled: timer.timerEnabled,
      timerDurationSec: timer.timerDurationSec,
    })
    throw new JeopardyError('TIMER_NOT_STARTED')
  }
  if (isPastRoundDeadline(round.roundEndsAt)) {
    logTimer('warn', 'submitJeopardyAnswer', 'deadline_passed', {
      sessionId,
      roundNumber,
      input: round.roundEndsAt,
    })
    const existing = await getSubmission(sessionId, roundNumber, studentSub)
    throw new JeopardyError('ANSWERS_LOCKED', existing?.answerJson ?? '[]')
  }
  const eligible = await eligibleSubsForRound(session!, round)
  if (eligible && !eligible.includes(studentSub)) {
    throw new JeopardyError('NOT_ON_ROSTER')
  }
  const question = parseQuestionJson(round.questionJson)
  if (!question) throw new Error('Question unavailable')
  const multi =
    (parseKeyJson(round.keyJson)?.correctDisplayedIndexes.length ?? 1) > 1
  validateSubmittedIndexes(indexes, question.options.length, multi)
  const now = new Date().toISOString()
  const keys = submissionKeys(sessionId, roundNumber, studentSub)
  const payload = JSON.stringify(indexes)
  try {
    await transact({
      TransactItems: [
        {
          Put: {
            TableName: submissionTableName(),
            Item: {
              ...keys,
              answerJson: payload,
              submittedAt: now,
            },
          },
        },
        {
          ConditionCheck: {
            TableName: participantTableName(),
            Key: { sessionId, studentSub },
            ConditionExpression: 'attribute_exists(studentSub)',
          },
        },
        {
          Update: {
            TableName: sessionTableName(),
            Key: { id: sessionId },
            UpdateExpression: 'SET stateVersion = stateVersion + :inc',
            ConditionExpression: '#phase = :open AND currentRound = :round',
            ExpressionAttributeNames: { '#phase': 'phase' },
            ExpressionAttributeValues: {
              ':open': 'open',
              ':round': roundNumber,
              ':inc': 1,
            },
          },
        },
      ],
    })
  } catch {
    const latest = await getSession(sessionId)
    const locked = await getSubmission(sessionId, roundNumber, studentSub)
    if (latest?.phase !== 'open' || latest.currentRound !== roundNumber) {
      throw new JeopardyError('ANSWERS_LOCKED', locked?.answerJson ?? payload)
    }
    throw new JeopardyError('STATE_VERSION_CONFLICT')
  }
  const latest = await getSession(sessionId)
  return sessionEvent(latest ?? session!, 'answer_submitted')
}

export async function renameJeopardyParticipant(
  identity: BankIdentity | null | undefined,
  args: Record<string, unknown>,
) {
  const sessionId = requireString(args, 'sessionId')
  const targetSub = requireString(args, 'studentSub')
  let expected = requireInt(args, 'expectedStateVersion')
  const displayNameRaw = args.displayName
  const hiddenRaw = args.hidden
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const session = await getSession(sessionId)
    assertSessionFound(session)
    requireHost(identity, session!)
    const participant = await getParticipant(sessionId, targetSub)
    if (!participant) throw new JeopardyError('NOT_ON_ROSTER')
    if (session!.stateVersion !== expected) {
      if (attempt === 0) {
        expected = session!.stateVersion
      } else {
        throw new JeopardyError('STATE_VERSION_CONFLICT')
      }
    }
    const displayName =
      typeof displayNameRaw === 'string' && displayNameRaw.trim()
        ? capDisplayName(displayNameRaw.trim())
        : participant.displayName
    const hidden =
      typeof hiddenRaw === 'boolean' ? hiddenRaw : Boolean(participant.hidden)
    try {
      await transact({
        TransactItems: [
          {
            Update: {
              TableName: participantTableName(),
              Key: { sessionId, studentSub: targetSub },
              UpdateExpression: 'SET displayName = :name, hidden = :hidden',
              ExpressionAttributeValues: {
                ':name': displayName,
                ':hidden': hidden,
              },
            },
          },
          {
            Update: {
              TableName: sessionTableName(),
              Key: { id: sessionId },
              UpdateExpression: 'SET stateVersion = :next',
              ConditionExpression: 'stateVersion = :expected',
              ExpressionAttributeValues: {
                ':next': expected + 1,
                ':expected': expected,
              },
            },
          },
        ],
      })
      const next = bumpSession(session!, {}, expected)
      return sessionEvent(next, 'participant_renamed')
    } catch (error) {
      if (isConditionalCheckFailed(error) && attempt === 0) {
        const latest = await getSession(sessionId)
        if (latest) expected = latest.stateVersion
        continue
      }
      if (isConditionalCheckFailed(error)) {
        throw new JeopardyError('STATE_VERSION_CONFLICT')
      }
      throw error
    }
  }
  throw new JeopardyError('STATE_VERSION_CONFLICT')
}

export async function getJeopardyState(
  identity: BankIdentity | null | undefined,
  sessionId: string,
) {
  const sub = requireSub(identity)
  const session = await getSession(sessionId)
  assertSessionExists(session)
  const host = isSessionHost(identity, session!.hostSub, coHosts(session!))
  const timer = sessionTimerConfig(session!)
  const participant = await getParticipant(sessionId, sub)
  const spectator = isFinalsSpectator(session!, sub, host, Boolean(participant))
  if (!host && !participant && !spectator) throw new JeopardyError('NOT_ON_ROSTER')
  const viewerRole = spectator ? 'spectator' : host ? 'host' : 'player'
  if (participant) {
    await updateParticipantSeen(sessionId, sub, new Date().toISOString())
  }
  const roster = await listParticipants(sessionId)
  const roundNumber = session!.currentRound ?? 0
  const round =
    roundNumber > 0 ? await getRound(sessionId, roundNumber) : null
  const question = round ? parseQuestionJson(round.questionJson) : null
  const key =
    round && round.phase === 'reveal' && !round.voided
      ? parseKeyJson(round.keyJson)
      : null
  const mySubmission =
    participant && round
      ? await getSubmission(sessionId, round.roundNumber, sub)
      : null
  const eligibleSubs = round
    ? await eligibleSubsForRound(session!, round)
    : null
  const roundSubmissions =
    round && session!.phase === 'open'
      ? await querySubmissionsForRound(sessionId, round.roundNumber)
      : []
  const submittedSubs = new Set(
    roundSubmissions
      .filter((row) => row.answerJson)
      .map((row) => row.roundStudent.slice(5)),
  )
  let submittedFlag: 'submitted' | 'waiting' | 'watching' = 'waiting'
  if (round) {
    if (eligibleSubs && !eligibleSubs.includes(sub)) submittedFlag = 'watching'
    else submittedFlag = mySubmission?.answerJson ? 'submitted' : 'waiting'
  }
  if (spectator) submittedFlag = 'watching'
  const activeRoster = eligibleSubs
    ? roster.filter((row) => eligibleSubs.includes(row.studentSub))
    : roster
  let voteCounts: number[] | null = null
  if (round && question && session!.phase !== 'open') {
    if (round.voteCountsJson) {
      voteCounts = JSON.parse(round.voteCountsJson) as number[]
    } else {
      const lockedSubmissions = await querySubmissionsForRound(
        sessionId,
        round.roundNumber,
      )
      const byStudent = new Map(
        lockedSubmissions.map((row) => [row.roundStudent.slice(5), row]),
      )
      voteCounts = tallyVoteCounts(
        activeRoster.map((row) => {
          const stored = byStudent.get(row.studentSub)
          return stored?.answerJson
            ? { answerIndexes: parseAnswerIndexes(stored.answerJson) }
            : { answerIndexes: [] as number[] }
        }),
        question.options.length,
      )
    }
  }
  const submittedCount = round
    ? activeRoster.filter((row) => submittedSubs.has(row.studentSub)).length
    : 0
  const roundProgress =
    host && round && session!.phase === 'open'
      ? { submitted: submittedCount, eligible: activeRoster.length }
      : undefined
  type StandingRow = {
    displayName: string
    score: number
    currentStreak: number
    bestStreak: number
    lastRoundDelta: number
    isYou: boolean
    openStatus?: 'submitted' | 'waiting' | 'watching'
    renameSub?: string
    isWinner?: boolean
    hidden?: boolean
    roundsAnswered?: number
    roundsCorrect?: number
  }
  const accuracyBySub = new Map<string, { answered: number; correct: number }>()
  if (session!.status === 'finished' || roomRole(session!) === 'heat') {
    for (const row of roster) {
      accuracyBySub.set(
        row.studentSub,
        await liveAccuracyForParticipant(sessionId, row.studentSub),
      )
    }
  }
  const winnerSet = new Set(
    session!.status === 'finished' ? winnerSubs(session!) : [],
  )
  const visibleRoster = roster.filter(
    (row) => host || !row.hidden || row.studentSub === sub,
  )
  const standings: StandingRow[] = visibleRoster.map((row) => {
    const entry: StandingRow = {
      displayName: row.displayName,
      score: row.score,
      currentStreak: row.currentStreak,
      bestStreak: row.bestStreak,
      lastRoundDelta: row.lastRoundDelta ?? 0,
      isYou: row.studentSub === sub,
      isWinner: winnerSet.has(row.studentSub),
      hidden: Boolean(row.hidden),
    }
    if (host) entry.renameSub = row.studentSub
    const accuracy = accuracyBySub.get(row.studentSub)
    if (accuracy) {
      entry.roundsAnswered = accuracy.answered
      entry.roundsCorrect = accuracy.correct
    }
    if (round && session!.phase === 'open') {
      const inEligible = eligibleSubs
        ? eligibleSubs.includes(row.studentSub)
        : true
      if (!inEligible) entry.openStatus = 'watching'
      else entry.openStatus = submittedSubs.has(row.studentSub) ? 'submitted' : 'waiting'
    }
    return entry
  })
  standings.sort(
    (a, b) => b.score - a.score || a.displayName.localeCompare(b.displayName),
  )
  const winnerRoster = host ? roster : visibleRoster
  const winnerNames = winnerRoster
    .filter((row) => winnerSet.has(row.studentSub))
    .map((row) => row.displayName)
  const tiebreakNames =
    host && session!.tiebreakSubsJson
      ? tiebreakSubs(session!).map(
          (tiedSub) =>
            roster.find((row) => row.studentSub === tiedSub)?.displayName ??
            'Tied player',
        )
      : undefined
  const tournamentPodiumTitle =
    roomRole(session!) === 'finals' && session!.status === 'finished'
      ? 'Tournament Champion'
      : undefined
  let domainBoard: Awaited<ReturnType<typeof buildDomainBoard>> | undefined
  let playedCellKeys: string[] | undefined
  if (session!.phase === 'setup' && session!.status !== 'lobby') {
    domainBoard = await buildDomainBoard(session!)
    playedCellKeys = playedBoardCellKeysFromRounds(await listRounds(sessionId))
  }
  const boardExhausted =
    domainBoard && playedCellKeys
      ? !boardHasPickableCell(
          jeopardyBoardColumns(domainBoard, UNTAGGED_DOMAIN_NUMBER, new Set(playedCellKeys)),
        )
      : undefined
  return {
    sessionId,
    cert: session!.cert,
    status: session!.status,
    phase: session!.phase,
    stateVersion: session!.stateVersion,
    viewerRole,
    tournamentId: session!.tournamentId,
    roomRole: roomRole(session!),
    roomLabel: session!.roomLabel,
    podiumTitle: tournamentPodiumTitle,
    joinCode: session!.phase === 'lobby' && host ? session!.joinCode : undefined,
    rosterLocked: Boolean(session!.rosterLockedAt),
    tiebreakChoicePending: Boolean(session!.tiebreakChoicePending),
    tiebreakNames,
    currentRound: roundNumber,
    isHost: host,
    pendingDomainNumber:
      session!.phase === 'setup' ? session!.pendingDomainNumber : undefined,
    pendingTierIndex:
      session!.phase === 'setup' ? session!.pendingTierIndex : undefined,
    pendingPointValue:
      session!.phase === 'setup' ? session!.pendingPointValue : undefined,
    pendingRoundSetup:
      session!.phase === 'setup'
        ? Boolean(session!.pendingRoundSetupAt)
        : undefined,
    timerEnabled: host ? timer.timerEnabled : undefined,
    timerDurationSec: host ? timer.timerDurationSec : undefined,
    roundProgress,
    submittedCount,
    eligibleCount: activeRoster.length,
    winners: session!.status === 'finished' ? winnerNames : [],
    crownWinnerSubs:
      host && session!.winnerSubsJson && session!.status !== 'finished'
        ? winnerSubs(session!)
        : undefined,
    domainBoard,
    playedCellKeys,
    boardExhausted,
    round: round
      ? {
          roundNumber: round.roundNumber,
          domainNumber: round.domainNumber,
          pointValue: round.pointValue,
          clueValue: resolveRoundClueValue({
            clueValue: round.clueValue,
            pointValue: round.pointValue,
            isTiebreaker: round.isTiebreaker,
          }),
          isTiebreaker: round.isTiebreaker,
          voided: round.voided ?? false,
          question: question && !host ? { ...question, id: '' } : question,
          reveal: key,
          voteCounts,
          roundEndsAt:
            session!.phase === 'open' ? round.roundEndsAt ?? undefined : undefined,
          roundTimerDurationSec:
            session!.phase === 'open' && timer.timerEnabled && timer.timerDurationSec > 0
              ? timer.timerDurationSec
              : undefined,
          roundTimerStarted:
            session!.phase === 'open'
              ? Boolean(round.roundEndsAt?.trim())
              : undefined,
          roundTimerPaused:
            session!.phase === 'open'
              ? isRoundTimerPaused(
                  timer.timerEnabled,
                  timer.timerDurationSec,
                  round.roundEndsAt,
                )
              : undefined,
          flaggedForReview: host
            ? Boolean(parseReviewFlagJson(round.reviewFlagJson))
            : undefined,
        }
      : null,
    myAnswer:
      mySubmission?.answerJson != null
        ? parseAnswerIndexes(mySubmission.answerJson)
        : null,
    mySubmissionStatus: submittedFlag,
    standings,
  }
}

export async function getJeopardyMissedReview(
  identity: BankIdentity | null | undefined,
  sessionId: string,
) {
  const sub = requireSub(identity)
  const session = await getSession(sessionId)
  if (!session || session.status !== 'finished') {
    throw new Error('Review is available only after the game finishes')
  }
  const participant = await getParticipant(sessionId, sub)
  const host = isSessionHost(identity, session.hostSub, coHosts(session))
  if (!participant) {
    if (host) return { items: [] }
    if (
      roomRole(session) === 'finals' &&
      !finalistSubs(session).includes(sub)
    ) {
      return { items: [] }
    }
    throw new JeopardyError('NOT_ON_ROSTER')
  }
  const submissions = await querySubmissionsForStudent(sessionId, sub)
  const submissionByRound = new Map<number, (typeof submissions)[number]>()
  for (const row of submissions) {
    const roundNo = Number(row.roundStudent.slice(0, 4))
    submissionByRound.set(roundNo, row)
  }
  const allRounds = (await listRounds(sessionId)).filter(
    (round) => round.phase === 'reveal' && !round.voided,
  )
  const items = []
  for (const round of allRounds) {
    if (round.isTiebreaker) {
      const eligible = parseSubList(round.eligibleSubsJson)
      if (!eligible.includes(sub)) continue
    }
    const row = submissionByRound.get(round.roundNumber)
    const missed = !row?.correct
    if (!missed && row?.answerJson) continue
    const question = parseQuestionJson(round.questionJson)
    const key = parseKeyJson(round.keyJson)
    if (!question || !key) continue
    const indexes = row?.answerJson ? parseAnswerIndexes(row.answerJson) : []
    items.push({
      roundNumber: round.roundNumber,
      isTiebreaker: round.isTiebreaker,
      stem: question.stem,
      options: question.options,
      yourAnswerIndexes: indexes,
      yourAnswerTexts: indexes.map((index) => question.options[index] ?? ''),
      correctAnswerTexts: key.correctAnswerTexts,
      explanation: key.explanation,
      whyCorrect: key.whyCorrect ?? key.explanation,
      optionBreakdown: key.optionBreakdown ?? [],
      correctDisplayedIndexes: key.correctDisplayedIndexes,
      sourceUrl: key.sourceUrl,
    })
  }
  return { items }
}
