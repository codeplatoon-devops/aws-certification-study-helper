import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { StoredBankItem } from '../../../shared/bankReview.ts'
import { JeopardyError } from '../../../shared/jeopardy/errors.ts'
import { parseKeyJson } from './sessionModel.ts'
import { roundStudentKey } from '../../../shared/jeopardy/roundKeys.ts'
import {
  advanceJeopardySession,
  configureJeopardyTimer,
  flagJeopardyQuestion,
  getJeopardyDomainBoard,
  getJeopardyState,
  renameJeopardyParticipant,
  setJeopardyRoundSetup,
  submitJeopardyAnswer,
} from './gameplay.ts'
import { memoryTransact } from './memoryBackend.ts'
import {
  hostIdentity,
  seedDiscussTiebreakerRound,
  seedLobbySession,
  seedParticipant,
  seedValidBank,
  studentIdentity,
  withMemory,
} from './testHarness.ts'

const staffPlayerIdentity = { sub: 'reviewer-2', groups: ['bank-reviewers'] }

const bankItem: StoredBankItem = {
  id: 'clf:tb-1',
  cert: 'clf',
  stem: 'Tie stem',
  options: ['A', 'B', 'C', 'D'],
  correctIndexes: [1],
  multiSelect: false,
  explanations: ['Because'],
  tags: [],
  domainNumber: 1,
  status: 'valid',
}

test('getJeopardyState works for finished sessions', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem, {
      status: 'finished',
      phase: 'finished',
      stateVersion: 3,
      winnerSubsJson: JSON.stringify(['student-a']),
      joinCode: undefined,
    })
    seedParticipant(mem, {
      sessionId: 'session-1',
      studentSub: 'student-a',
      displayName: 'Alex',
      score: 5,
      currentStreak: 0,
      bestStreak: 1,
    })
    const state = await getJeopardyState(studentIdentity('student-a'), 'session-1')
    assert.equal(state.status, 'finished')
    assert.deepEqual(state.winners, ['Alex'])
    assert.equal(state.joinCode, undefined)
    assert.equal(state.standings[0]?.isWinner, true)
  })
})

test('non-participant cannot read session state', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem, { status: 'active', phase: 'setup' })
    await assert.rejects(
      () => getJeopardyState(studentIdentity('outsider'), 'session-1'),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'NOT_ON_ROSTER',
    )
  })
})

test('host can rename a participant and bump stateVersion', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem, {
      status: 'active',
      phase: 'setup',
      stateVersion: 4,
    })
    seedParticipant(mem, {
      sessionId: 'session-1',
      studentSub: 'student-a',
      displayName: 'Alex',
      score: 2,
      currentStreak: 0,
      bestStreak: 1,
    })
    const event = await renameJeopardyParticipant(hostIdentity(), {
      sessionId: 'session-1',
      studentSub: 'student-a',
      displayName: 'Alexander',
      expectedStateVersion: 4,
    })
    assert.equal(event.stateVersion, 5)
    assert.equal(event.eventType, 'participant_renamed')
    const row = mem.participants.get(mem.participantKey('session-1', 'student-a'))
    assert.equal(row?.displayName, 'Alexander')
    const session = mem.sessions.get('session-1')
    assert.equal(session?.stateVersion, 5)
  })
})

test('rename retries once when expectedStateVersion is stale', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem, {
      status: 'active',
      phase: 'open',
      currentRound: 1,
      stateVersion: 8,
    })
    seedParticipant(mem, {
      sessionId: 'session-1',
      studentSub: 'student-a',
      displayName: 'Alex',
      score: 0,
      currentStreak: 0,
      bestStreak: 0,
    })
    const event = await renameJeopardyParticipant(hostIdentity(), {
      sessionId: 'session-1',
      studentSub: 'student-a',
      displayName: 'Ali',
      expectedStateVersion: 5,
    })
    assert.equal(event.stateVersion, 9)
    const row = mem.participants.get(mem.participantKey('session-1', 'student-a'))
    assert.equal(row?.displayName, 'Ali')
  })
})

test('non-host bank-reviewer receives FORBIDDEN for host operations', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem, { status: 'active', phase: 'setup' })
    await assert.rejects(
      () =>
        getJeopardyDomainBoard(
          { sub: 'other-reviewer', groups: ['bank-reviewers'] },
          'session-1',
        ),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'FORBIDDEN',
    )
  })
})

test('staff player on roster can submit and is scored like a student', async () => {
  await withMemory(async (mem) => {
    const session = seedLobbySession(mem, {
      status: 'active',
      phase: 'open',
      currentRound: 1,
      stateVersion: 1,
    })
    seedParticipant(mem, {
      sessionId: session.id,
      studentSub: staffPlayerIdentity.sub!,
      displayName: 'Troy',
      score: 0,
      currentStreak: 0,
      bestStreak: 0,
    })
    const round = seedDiscussTiebreakerRound(mem, session, bankItem, [])
    mem.rounds.set(mem.roundKey(session.id, 1), {
      ...round,
      isTiebreaker: false,
      phase: 'open',
      pointValue: 1,
      roundEndsAt: new Date(Date.now() + 60_000).toISOString(),
    })
    await submitJeopardyAnswer(staffPlayerIdentity, {
      sessionId: session.id,
      answerIndexesJson: '[1]',
    })
    const state = await getJeopardyState(staffPlayerIdentity, session.id)
    assert.equal(state.isHost, false)
    assert.deepEqual(state.myAnswer, [1])
    assert.equal(state.standings.some((row) => row.isYou), true)
  })
})

test('staff player does not receive host answer key during open or discuss', async () => {
  await withMemory(async (mem) => {
    const session = seedLobbySession(mem, {
      status: 'active',
      phase: 'open',
      currentRound: 1,
      stateVersion: 1,
    })
    seedValidBank(mem, bankItem)
    seedParticipant(mem, {
      sessionId: session.id,
      studentSub: staffPlayerIdentity.sub!,
      displayName: 'Troy',
      score: 0,
      currentStreak: 0,
      bestStreak: 0,
    })
    const round = seedDiscussTiebreakerRound(mem, session, bankItem, [])
    mem.rounds.set(mem.roundKey(session.id, 1), {
      ...round,
      isTiebreaker: false,
      phase: 'open',
      pointValue: 1,
    })
    const playerState = await getJeopardyState(staffPlayerIdentity, session.id)
    assert.equal(playerState.isHost, false)
    assert.equal(playerState.round?.question?.id, '')
    assert.equal(playerState.round?.reveal, null)
    assert.equal(
      JSON.stringify(playerState.round).includes('correctAnswerTexts'),
      false,
    )

    mem.rounds.set(mem.roundKey(session.id, 1), {
      ...round,
      isTiebreaker: false,
      phase: 'discuss',
      pointValue: 1,
    })
    mem.sessions.set(session.id, {
      ...session,
      phase: 'discuss',
    })
    const discussState = await getJeopardyState(staffPlayerIdentity, session.id)
    assert.equal(discussState.round?.reveal, null)

    const hostState = await getJeopardyState(hostIdentity(), session.id)
    assert.equal(hostState.isHost, true)
    assert.ok(hostState.round?.question?.id)
  })
})

test('tie pending blocks main round setup', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem, {
      status: 'active',
      phase: 'setup',
      stateVersion: 2,
      tiebreakChoicePending: true,
      tiebreakSubsJson: JSON.stringify(['a', 'b']),
    })
    await assert.rejects(
      () =>
        setJeopardyRoundSetup(hostIdentity(), {
          sessionId: 'session-1',
          domainNumber: 1,
          tierIndex: 0,
          pointValue: 1,
          expectedStateVersion: 2,
        }),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'FORBIDDEN',
    )
  })
})

test('tiebreaker reveal with one correct answer finishes with sole winner', async () => {
  await withMemory(async (mem) => {
    const session = seedLobbySession(mem, {
      status: 'tiebreak',
      phase: 'discuss',
      currentRound: 1,
      stateVersion: 4,
      tiebreakSubsJson: JSON.stringify(['student-a', 'student-b']),
    })
    seedParticipant(mem, {
      sessionId: session.id,
      studentSub: 'student-a',
      displayName: 'A',
      score: 10,
      currentStreak: 1,
      bestStreak: 1,
    })
    seedParticipant(mem, {
      sessionId: session.id,
      studentSub: 'student-b',
      displayName: 'B',
      score: 10,
      currentStreak: 0,
      bestStreak: 0,
    })
    const round = seedDiscussTiebreakerRound(mem, session, bankItem, [
      'student-a',
      'student-b',
    ])
    const key = parseKeyJson(round.keyJson)!
    const roundStudent = roundStudentKey(1, 'student-a')
    mem.submissions.set(mem.submissionKey(session.id, roundStudent), {
        sessionId: session.id,
        roundStudent,
        studentRound: 'student-a#0001',
        answerJson: JSON.stringify(key.correctDisplayedIndexes),
        submittedAt: new Date().toISOString(),
      },
    )
    const event = await advanceJeopardySession(hostIdentity(), {
      sessionId: session.id,
      action: 'reveal',
      expectedStateVersion: 4,
    })
    assert.equal(event.eventType, 'tiebreaker_won')
    const afterReveal = mem.sessions.get(session.id)!
    assert.equal(afterReveal.phase, 'reveal')
    assert.equal(afterReveal.winnerSubsJson, JSON.stringify(['student-a']))
    const finishedEvent = await advanceJeopardySession(hostIdentity(), {
      sessionId: session.id,
      action: 'next',
      expectedStateVersion: afterReveal.stateVersion,
    })
    assert.equal(finishedEvent.eventType, 'session_finished')
    assert.equal(mem.sessions.get(session.id)!.status, 'finished')
  })
})

test('reveal is idempotent under double-click', async () => {
  await withMemory(async (mem) => {
    const session = seedLobbySession(mem, {
      status: 'tiebreak',
      phase: 'discuss',
      currentRound: 1,
      stateVersion: 1,
      tiebreakSubsJson: JSON.stringify(['student-a']),
    })
    seedParticipant(mem, {
      sessionId: session.id,
      studentSub: 'student-a',
      displayName: 'A',
      score: 1,
      currentStreak: 0,
      bestStreak: 0,
    })
    seedDiscussTiebreakerRound(mem, session, bankItem, ['student-a'])
    await advanceJeopardySession(hostIdentity(), {
      sessionId: session.id,
      action: 'reveal',
      expectedStateVersion: 1,
    })
    await assert.rejects(() =>
      advanceJeopardySession(hostIdentity(), {
        sessionId: session.id,
        action: 'reveal',
        expectedStateVersion: 2,
      }),
    )
  })
})

test('submit overwrites the answer while the round is open', async () => {
  await withMemory(async (mem) => {
    const session = seedLobbySession(mem, {
      status: 'active',
      phase: 'open',
      currentRound: 1,
      stateVersion: 1,
    })
    seedParticipant(mem, {
      sessionId: session.id,
      studentSub: 'student-a',
      displayName: 'A',
      score: 0,
      currentStreak: 0,
      bestStreak: 0,
    })
    const round = seedDiscussTiebreakerRound(mem, session, bankItem, [])
    mem.rounds.set(mem.roundKey(session.id, 1), {
      ...round,
      isTiebreaker: false,
      phase: 'open',
      pointValue: 1,
      roundEndsAt: new Date(Date.now() + 60_000).toISOString(),
    })
    await submitJeopardyAnswer(studentIdentity('student-a'), {
      sessionId: session.id,
      answerIndexesJson: '[0]',
    })
    await submitJeopardyAnswer(studentIdentity('student-a'), {
      sessionId: session.id,
      answerIndexesJson: '[1]',
    })
    const stored = [...mem.submissions.values()][0]
    assert.equal(stored?.answerJson, '[1]')
    const state = await getJeopardyState(studentIdentity('student-a'), session.id)
    assert.deepEqual(state.myAnswer, [1])
    assert.equal(state.submittedCount, 1)
    assert.equal(state.standings[0]?.openStatus, 'submitted')
    assert.deepEqual(state.roundProgress, undefined)
    assert.equal(
      JSON.stringify(state).includes('student-a'),
      false,
    )
  })
})

test('submit after lock returns ANSWERS_LOCKED with the stored answer', async () => {
  await withMemory(async (mem) => {
    const session = seedLobbySession(mem, {
      status: 'active',
      phase: 'discuss',
      currentRound: 1,
      stateVersion: 2,
    })
    seedParticipant(mem, {
      sessionId: session.id,
      studentSub: 'student-a',
      displayName: 'A',
      score: 0,
      currentStreak: 0,
      bestStreak: 0,
    })
    const round = seedDiscussTiebreakerRound(mem, session, bankItem, [])
    mem.rounds.set(mem.roundKey(session.id, 1), {
      ...round,
      isTiebreaker: false,
      phase: 'discuss',
      pointValue: 1,
    })
    mem.submissions.set(mem.submissionKey(session.id, '0001#student-a'), {
      sessionId: session.id,
      roundStudent: '0001#student-a',
      studentRound: 'student-a#0001',
      answerJson: '[0]',
      submittedAt: new Date().toISOString(),
    })
    await assert.rejects(
      () =>
        submitJeopardyAnswer(studentIdentity('student-a'), {
          sessionId: session.id,
          answerIndexesJson: '[1]',
        }),
      (error: unknown) =>
        error instanceof JeopardyError &&
        error.code === 'ANSWERS_LOCKED' &&
        error.message === '[0]',
    )
  })
})

test('finished reveal does not leak key to students', async () => {
  await withMemory(async (mem) => {
    const session = seedLobbySession(mem, {
      status: 'active',
      phase: 'reveal',
      currentRound: 1,
      stateVersion: 2,
    })
    seedParticipant(mem, {
      sessionId: session.id,
      studentSub: 'student-a',
      displayName: 'A',
      score: 0,
      currentStreak: 0,
      bestStreak: 0,
    })
    const round = seedDiscussTiebreakerRound(mem, session, bankItem, [])
    mem.rounds.set(mem.roundKey(session.id, 1), {
      ...round,
      isTiebreaker: false,
      phase: 'reveal',
      voided: true,
    })
    seedValidBank(mem, { ...bankItem, status: 'retire' })
    const state = await getJeopardyState(studentIdentity('student-a'), 'session-1')
    assert.equal(state.round?.reveal, null)
  })
})

test('endGame from tiebreak reveal with sole winner finishes session', async () => {
  await withMemory(async (mem) => {
    const session = seedLobbySession(mem, {
      status: 'tiebreak',
      phase: 'reveal',
      currentRound: 2,
      stateVersion: 6,
      winnerSubsJson: JSON.stringify(['student-a']),
    })
    seedParticipant(mem, {
      sessionId: session.id,
      studentSub: 'student-a',
      displayName: 'A',
      score: 5,
      currentStreak: 0,
      bestStreak: 1,
    })
    const event = await advanceJeopardySession(hostIdentity(), {
      sessionId: session.id,
      action: 'endGame',
      expectedStateVersion: 6,
    })
    assert.equal(event.eventType, 'session_finished')
    assert.equal(mem.sessions.get(session.id)!.status, 'finished')
  })
})

test('host can end game from setup when all domains are dry', async () => {
  await withMemory(async (mem) => {
    const session = seedLobbySession(mem, {
      status: 'active',
      phase: 'setup',
      stateVersion: 4,
      rosterLockedAt: new Date().toISOString(),
      currentRound: 2,
    })
    seedParticipant(mem, {
      sessionId: session.id,
      studentSub: 'student-a',
      displayName: 'A',
      score: 3,
      currentStreak: 0,
      bestStreak: 1,
    })
    seedParticipant(mem, {
      sessionId: session.id,
      studentSub: 'student-b',
      displayName: 'B',
      score: 1,
      currentStreak: 0,
      bestStreak: 0,
    })
    const event = await advanceJeopardySession(hostIdentity(), {
      sessionId: session.id,
      action: 'endGame',
      expectedStateVersion: 4,
    })
    assert.equal(event.eventType, 'session_finished')
    assert.equal(mem.sessions.get(session.id)!.status, 'finished')
  })
})

test('missing submission resets streak on reveal', async () => {
  await withMemory(async (mem) => {
    const session = seedLobbySession(mem, {
      status: 'active',
      phase: 'discuss',
      currentRound: 1,
      stateVersion: 1,
    })
    seedParticipant(mem, {
      sessionId: session.id,
      studentSub: 'student-a',
      displayName: 'A',
      score: 3,
      currentStreak: 2,
      bestStreak: 2,
    })
    const round = seedDiscussTiebreakerRound(mem, session, bankItem, [])
    mem.rounds.set(mem.roundKey(session.id, 1), {
      ...round,
      isTiebreaker: false,
      phase: 'discuss',
      pointValue: 1,
    })
    await advanceJeopardySession(hostIdentity(), {
      sessionId: session.id,
      action: 'reveal',
      expectedStateVersion: 1,
    })
    const row = mem.participants.get(mem.participantKey(session.id, 'student-a'))
    assert.equal(row?.currentStreak, 0)
    assert.equal(row?.score, 3)
  })
})

test('hidden student still sees their own standing and winner name', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem, {
      status: 'finished',
      phase: 'finished',
      stateVersion: 3,
      winnerSubsJson: JSON.stringify(['student-a']),
      joinCode: undefined,
    })
    seedParticipant(mem, {
      sessionId: 'session-1',
      studentSub: 'student-a',
      displayName: 'Alex',
      score: 5,
      currentStreak: 0,
      bestStreak: 1,
      hidden: true,
    })
    seedParticipant(mem, {
      sessionId: 'session-1',
      studentSub: 'student-b',
      displayName: 'Blair',
      score: 2,
      currentStreak: 0,
      bestStreak: 0,
    })
    const hiddenView = await getJeopardyState(
      studentIdentity('student-a'),
      'session-1',
    )
    assert.equal(hiddenView.standings.some((row) => row.isYou), true)
    assert.equal(
      hiddenView.standings.find((row) => row.isYou)?.displayName,
      'Alex',
    )
    assert.deepEqual(hiddenView.winners, ['Alex'])
    const otherView = await getJeopardyState(
      studentIdentity('student-b'),
      'session-1',
    )
    assert.equal(
      otherView.standings.some((row) => row.displayName === 'Alex'),
      false,
    )
    assert.deepEqual(otherView.winners, [])
    const hostView = await getJeopardyState(hostIdentity(), 'session-1')
    assert.equal(
      hostView.standings.some((row) => row.displayName === 'Alex' && row.hidden),
      true,
    )
    assert.deepEqual(hostView.winners, ['Alex'])
  })
})

test('students do not receive the bank item id on an open question', async () => {
  await withMemory(async (mem) => {
    const session = seedLobbySession(mem, {
      status: 'active',
      phase: 'open',
      currentRound: 1,
      stateVersion: 1,
    })
    seedParticipant(mem, {
      sessionId: session.id,
      studentSub: 'student-a',
      displayName: 'A',
      score: 0,
      currentStreak: 0,
      bestStreak: 0,
    })
    const round = seedDiscussTiebreakerRound(mem, session, bankItem, [])
    mem.rounds.set(mem.roundKey(session.id, 1), {
      ...round,
      isTiebreaker: false,
      phase: 'open',
      pointValue: 1,
    })
    const student = await getJeopardyState(
      studentIdentity('student-a'),
      session.id,
    )
    const host = await getJeopardyState(hostIdentity(), session.id)
    assert.equal(student.round?.question?.id, '')
    assert.equal(host.round?.question?.id, bankItem.id)
  })
})

test('lock writes vote counts from submissions stored before discuss', async () => {
  await withMemory(async (mem) => {
    const session = seedLobbySession(mem, {
      status: 'active',
      phase: 'open',
      currentRound: 1,
      stateVersion: 1,
    })
    seedParticipant(mem, {
      sessionId: session.id,
      studentSub: 'student-a',
      displayName: 'A',
      score: 0,
      currentStreak: 0,
      bestStreak: 0,
    })
    const round = seedDiscussTiebreakerRound(mem, session, bankItem, [])
    mem.rounds.set(mem.roundKey(session.id, 1), {
      ...round,
      isTiebreaker: false,
      phase: 'open',
      pointValue: 1,
      roundEndsAt: new Date(Date.now() + 60_000).toISOString(),
    })
    await submitJeopardyAnswer(studentIdentity('student-a'), {
      sessionId: session.id,
      answerIndexesJson: '[1]',
    })
    const afterSubmit = mem.sessions.get(session.id)!
    await advanceJeopardySession(hostIdentity(), {
      sessionId: session.id,
      action: 'lock',
      expectedStateVersion: afterSubmit.stateVersion,
    })
    const locked = mem.rounds.get(mem.roundKey(session.id, 1))
    assert.equal(locked?.phase, 'discuss')
    assert.deepEqual(JSON.parse(locked?.voteCountsJson ?? '[]'), [0, 1, 0, 0])
  })
})

test('lock retry finishes vote counts after answers already closed', async () => {
  await withMemory(async (mem) => {
    const session = seedLobbySession(mem, {
      status: 'active',
      phase: 'discuss',
      currentRound: 1,
      stateVersion: 2,
    })
    seedParticipant(mem, {
      sessionId: session.id,
      studentSub: 'student-a',
      displayName: 'A',
      score: 0,
      currentStreak: 0,
      bestStreak: 0,
    })
    const round = seedDiscussTiebreakerRound(mem, session, bankItem, [])
    mem.rounds.set(mem.roundKey(session.id, 1), {
      ...round,
      isTiebreaker: false,
      phase: 'discuss',
      pointValue: 1,
    })
    const roundStudent = roundStudentKey(1, 'student-a')
    mem.submissions.set(mem.submissionKey(session.id, roundStudent), {
      sessionId: session.id,
      roundStudent,
      studentRound: 'student-a#0001',
      answerJson: '[1]',
      submittedAt: new Date().toISOString(),
    })
    const stateBeforeRetry = await getJeopardyState(hostIdentity(), session.id)
    assert.deepEqual(stateBeforeRetry.round?.voteCounts, [0, 1, 0, 0])
    await advanceJeopardySession(hostIdentity(), {
      sessionId: session.id,
      action: 'lock',
      expectedStateVersion: 1,
    })
    const locked = mem.rounds.get(mem.roundKey(session.id, 1))
    assert.equal(locked?.phase, 'discuss')
    assert.deepEqual(JSON.parse(locked?.voteCountsJson ?? '[]'), [0, 1, 0, 0])
    assert.equal(mem.sessions.get(session.id)!.stateVersion, 2)
  })
})

test('reveal refuses a participant already graded for the round', async () => {
  await withMemory(async (mem) => {
    const session = seedLobbySession(mem, {
      status: 'active',
      phase: 'discuss',
      currentRound: 1,
      stateVersion: 1,
    })
    seedParticipant(mem, {
      sessionId: session.id,
      studentSub: 'student-a',
      displayName: 'A',
      score: 3,
      currentStreak: 2,
      bestStreak: 2,
      lastGradedRound: 1,
    })
    const round = seedDiscussTiebreakerRound(mem, session, bankItem, [])
    mem.rounds.set(mem.roundKey(session.id, 1), {
      ...round,
      isTiebreaker: false,
      phase: 'discuss',
      pointValue: 1,
    })
    await assert.rejects(() =>
      advanceJeopardySession(hostIdentity(), {
        sessionId: session.id,
        action: 'reveal',
        expectedStateVersion: 1,
      }),
    )
    assert.equal(mem.sessions.get(session.id)!.phase, 'discuss')
  })
})

test('configureJeopardyTimer persists timer settings in lobby', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem, {
      status: 'lobby',
      phase: 'lobby',
      stateVersion: 0,
      timerEnabled: true,
      timerDurationSec: 60,
    })
    const event = await configureJeopardyTimer(hostIdentity(), {
      sessionId: 'session-1',
      timerEnabled: false,
      timerDurationSec: 30,
      expectedStateVersion: 0,
    })
    assert.equal(event.eventType, 'timer_configured')
    const row = mem.sessions.get('session-1')!
    assert.equal(row.timerEnabled, false)
    assert.equal(row.timerDurationSec, 30)
  })
})

test('configureJeopardyTimer stores a 15 second duration', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem, {
      status: 'lobby',
      phase: 'lobby',
      stateVersion: 0,
      timerEnabled: true,
      timerDurationSec: 60,
    })
    await configureJeopardyTimer(hostIdentity(), {
      sessionId: 'session-1',
      timerEnabled: true,
      timerDurationSec: 15,
      expectedStateVersion: 0,
    })
    const row = mem.sessions.get('session-1')!
    assert.equal(row.timerDurationSec, 15)
  })
})

test('submit before host starts timer returns TIMER_NOT_STARTED', async () => {
  await withMemory(async (mem) => {
    const session = seedLobbySession(mem, {
      status: 'active',
      phase: 'open',
      currentRound: 1,
      stateVersion: 2,
      timerEnabled: true,
      timerDurationSec: 60,
    })
    seedParticipant(mem, {
      sessionId: session.id,
      studentSub: 'student-a',
      displayName: 'A',
      score: 0,
      currentStreak: 0,
      bestStreak: 0,
    })
    const round = seedDiscussTiebreakerRound(mem, session, bankItem, [])
    mem.rounds.set(mem.roundKey(session.id, 1), {
      ...round,
      isTiebreaker: false,
      phase: 'open',
      pointValue: 1,
    })
    await assert.rejects(
      () =>
        submitJeopardyAnswer(studentIdentity('student-a'), {
          sessionId: session.id,
          answerIndexesJson: '[1]',
        }),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'TIMER_NOT_STARTED',
    )
  })
})

test('startTimer action sets roundEndsAt while clue is open', async () => {
  await withMemory(async (mem) => {
    const session = seedLobbySession(mem, {
      status: 'active',
      phase: 'open',
      currentRound: 1,
      stateVersion: 2,
      timerEnabled: true,
      timerDurationSec: 45,
    })
    const round = seedDiscussTiebreakerRound(mem, session, bankItem, [])
    mem.rounds.set(mem.roundKey(session.id, 1), {
      ...round,
      isTiebreaker: false,
      phase: 'open',
      pointValue: 1,
    })
    const event = await advanceJeopardySession(hostIdentity(), {
      sessionId: session.id,
      action: 'startTimer',
      expectedStateVersion: 2,
    })
    assert.equal(event.eventType, 'timer_started')
    const stored = mem.rounds.get(mem.roundKey(session.id, 1))!
    assert.ok(stored.roundEndsAt)
    const state = await getJeopardyState(hostIdentity(), session.id)
    assert.equal(state.round?.roundTimerStarted, true)
    assert.equal(state.round?.roundTimerPaused, false)
  })
})

test('submit after roundEndsAt returns ANSWERS_LOCKED', async () => {
  await withMemory(async (mem) => {
    const session = seedLobbySession(mem, {
      status: 'active',
      phase: 'open',
      currentRound: 1,
      stateVersion: 2,
    })
    seedParticipant(mem, {
      sessionId: session.id,
      studentSub: 'student-a',
      displayName: 'A',
      score: 0,
      currentStreak: 0,
      bestStreak: 0,
    })
    const round = seedDiscussTiebreakerRound(mem, session, bankItem, [])
    mem.rounds.set(mem.roundKey(session.id, 1), {
      ...round,
      isTiebreaker: false,
      phase: 'open',
      pointValue: 1,
      roundEndsAt: '2020-01-01T00:00:00.000Z',
    })
    await assert.rejects(
      () =>
        submitJeopardyAnswer(studentIdentity('student-a'), {
          sessionId: session.id,
          answerIndexesJson: '[1]',
        }),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'ANSWERS_LOCKED',
    )
  })
})

test('flagJeopardyQuestion is host-only and stores review flag on round', async () => {
  await withMemory(async (mem) => {
    const session = seedLobbySession(mem, {
      status: 'active',
      phase: 'open',
      currentRound: 1,
      stateVersion: 2,
    })
    seedParticipant(mem, {
      sessionId: session.id,
      studentSub: 'student-a',
      displayName: 'A',
      score: 0,
      currentStreak: 0,
      bestStreak: 0,
    })
    const round = seedDiscussTiebreakerRound(mem, session, bankItem, [])
    mem.rounds.set(mem.roundKey(session.id, 1), {
      ...round,
      isTiebreaker: false,
      phase: 'open',
      bankItemId: bankItem.id,
    })
    await assert.rejects(
      () =>
        flagJeopardyQuestion(studentIdentity('student-a'), {
          sessionId: session.id,
          note: 'bad',
          expectedStateVersion: 2,
        }),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'FORBIDDEN',
    )
    await flagJeopardyQuestion(hostIdentity(), {
      sessionId: session.id,
      note: 'Stem typo',
      expectedStateVersion: 2,
    })
    const stored = mem.rounds.get(mem.roundKey(session.id, 1))!
    assert.match(String(stored.reviewFlagJson ?? ''), /Stem typo/)
    const hostView = await getJeopardyState(hostIdentity(), session.id)
    assert.equal(hostView.round?.flaggedForReview, true)
  })
})

test('flag during reveal phase applies bank needs_edit immediately', async () => {
  await withMemory(async (mem) => {
    seedValidBank(mem, bankItem)
    const session = seedLobbySession(mem, {
      status: 'active',
      phase: 'reveal',
      currentRound: 1,
      stateVersion: 2,
    })
    const round = seedDiscussTiebreakerRound(mem, session, bankItem, [])
    mem.rounds.set(mem.roundKey(session.id, 1), {
      ...round,
      isTiebreaker: false,
      phase: 'reveal',
      bankItemId: bankItem.id,
    })
    await flagJeopardyQuestion(hostIdentity(), {
      sessionId: session.id,
      note: 'Bad choice wording',
      expectedStateVersion: 2,
    })
    const row = mem.bankRows.get(bankItem.id)!
    assert.equal(row.status, 'needs_edit')
    assert.match(String(row.notes ?? ''), /Bad choice wording/)
  })
})

test('setJeopardyRoundSetup rejects untagged domainNumber -1', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem, { status: 'active', phase: 'setup', stateVersion: 1 })
    seedValidBank(mem, {
      id: 'aif:aip.csv:1',
      cert: 'aif',
      stem: 'Q',
      options: ['A', 'B'],
      correctIndexes: [0],
      multiSelect: false,
      explanations: [],
      tags: [],
      domainNumber: 1,
      status: 'valid',
    })
    await assert.rejects(
      () =>
        setJeopardyRoundSetup(hostIdentity(), {
          sessionId: 'session-1',
          domainNumber: -1,
          tierIndex: 0,
          pointValue: 1,
          expectedStateVersion: 1,
        }),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'FORBIDDEN',
    )
  })
})

test('openMainRound awards clue dollars on correct reveal', async () => {
  await withMemory(async (mem) => {
    const session = seedLobbySession(mem, {
      cert: 'aif',
      status: 'active',
      phase: 'setup',
      stateVersion: 2,
      rosterLockedAt: new Date().toISOString(),
      currentRound: 0,
    })
    seedParticipant(mem, {
      sessionId: session.id,
      studentSub: 'student-a',
      displayName: 'A',
      score: 0,
      currentStreak: 0,
      bestStreak: 0,
    })
    const item: StoredBankItem = {
      id: 'aif:aip.csv:42',
      cert: 'aif',
      stem: 'Pick ML platform',
      options: ['Amazon SageMaker AI.', 'Amazon S3.'],
      correctIndexes: [0],
      multiSelect: false,
      explanations: ['SageMaker is the ML platform.'],
      tags: [],
      domainNumber: 1,
      status: 'valid',
    }
    seedValidBank(mem, item)
    await setJeopardyRoundSetup(hostIdentity(), {
      sessionId: session.id,
      domainNumber: 1,
      tierIndex: 0,
      pointValue: 2,
      expectedStateVersion: 2,
    })
    const afterSetup = mem.sessions.get(session.id)!
    await advanceJeopardySession(hostIdentity(), {
      sessionId: session.id,
      action: 'openMainRound',
      domainNumber: 1,
      tierIndex: 0,
      pointValue: 2,
      expectedStateVersion: afterSetup.stateVersion,
    })
    const afterOpen = mem.sessions.get(session.id)!
    await advanceJeopardySession(hostIdentity(), {
      sessionId: session.id,
      action: 'startTimer',
      expectedStateVersion: afterOpen.stateVersion,
    })
    const openedRound = mem.rounds.get(mem.roundKey(session.id, 1))!
    const roundKey = parseKeyJson(openedRound.keyJson)!
    const correctIndex = roundKey.correctDisplayedIndexes[0] ?? 0
    await submitJeopardyAnswer(studentIdentity('student-a'), {
      sessionId: session.id,
      answerIndexesJson: JSON.stringify([correctIndex]),
    })
    const discussSession = mem.sessions.get(session.id)!
    await advanceJeopardySession(hostIdentity(), {
      sessionId: session.id,
      action: 'lock',
      expectedStateVersion: discussSession.stateVersion,
    })
    const lockedSession = mem.sessions.get(session.id)!
    await advanceJeopardySession(hostIdentity(), {
      sessionId: session.id,
      action: 'reveal',
      expectedStateVersion: lockedSession.stateVersion,
    })
    const participant = mem.participants.get(
      mem.participantKey(session.id, 'student-a'),
    )
    assert.equal(participant?.score, 200)
    assert.equal(participant?.lastRoundDelta, 200)
    const state = await getJeopardyState(studentIdentity('student-a'), session.id)
    assert.equal(state.round?.clueValue, 200)
  })
})

test('memory backend rejects unused expression values', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem, { status: 'active', phase: 'discuss', stateVersion: 1 })
    await assert.rejects(
      () =>
        memoryTransact({
          TransactItems: [
            {
              Update: {
                TableName: 'JeopardySession-test',
                Key: { id: 'session-1' },
                UpdateExpression: 'SET #phase = :reveal, stateVersion = :next',
                ConditionExpression: '#phase = :discuss AND stateVersion = :expected',
                ExpressionAttributeNames: { '#phase': 'phase' },
                ExpressionAttributeValues: {
                  ':phase': 'reveal',
                  ':reveal': 'reveal',
                  ':next': 2,
                  ':discuss': 'discuss',
                  ':expected': 1,
                },
              },
            },
          ],
        }),
      /Unused ExpressionAttributeValues: :phase/,
    )
  })
})