import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { JeopardyError } from '../../../shared/jeopardy/errors.ts'
import { JOIN_RATE_LIMIT_MAX } from '../../../shared/jeopardy/constants.ts'
import { sessionEvent } from './events.ts'
import { joinJeopardySession } from './createJoin.ts'
import {
  advanceJeopardySession,
  getJeopardyMissedReview,
  getJeopardyState,
  renameJeopardyParticipant,
  setJeopardyRoundSetup,
  submitJeopardyAnswer,
} from './gameplay.ts'
import {
  hostIdentity,
  seedLobbySession,
  seedParticipant,
  studentIdentity,
  withMemory,
} from './testHarness.ts'

const here = dirname(fileURLToPath(import.meta.url))

function readDataResource(): string {
  return readFileSync(resolve(here, '../../data/resource.ts'), 'utf8')
}

test('attack 1: non-participant getJeopardyState is NOT_ON_ROSTER with no payload', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem, { status: 'active', phase: 'open', stateVersion: 2 })
    seedParticipant(mem, {
      sessionId: 'session-1',
      studentSub: 'student-a',
      displayName: 'Alex',
      score: 0,
      currentStreak: 0,
      bestStreak: 0,
    })
    await assert.rejects(
      () => getJeopardyState(studentIdentity('outsider'), 'session-1'),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'NOT_ON_ROSTER',
    )
  })
})

test('attack 2: non-participant getJeopardyMissedReview is refused', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem, {
      status: 'finished',
      phase: 'finished',
      stateVersion: 4,
      winnerSubsJson: JSON.stringify(['student-a']),
    })
    seedParticipant(mem, {
      sessionId: 'session-1',
      studentSub: 'student-a',
      displayName: 'Alex',
      score: 1,
      currentStreak: 0,
      bestStreak: 0,
    })
    await assert.rejects(
      () => getJeopardyMissedReview(studentIdentity('outsider'), 'session-1'),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'NOT_ON_ROSTER',
    )
  })
})

test('attack 3: rostered student cannot load missed review before FINISHED', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem, { status: 'active', phase: 'reveal', stateVersion: 3 })
    seedParticipant(mem, {
      sessionId: 'session-1',
      studentSub: 'student-a',
      displayName: 'Alex',
      score: 0,
      currentStreak: 0,
      bestStreak: 0,
    })
    await assert.rejects(
      () => getJeopardyMissedReview(studentIdentity('student-a'), 'session-1'),
      /after the game finishes/,
    )
  })
})

test('attack 4: submit after host locks answers yields ANSWERS_LOCKED', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem, {
      status: 'active',
      phase: 'discuss',
      currentRound: 1,
      stateVersion: 5,
    })
    seedParticipant(mem, {
      sessionId: 'session-1',
      studentSub: 'student-a',
      displayName: 'Alex',
      score: 0,
      currentStreak: 0,
      bestStreak: 0,
    })
    mem.rounds.set('session-1#1', {
      sessionId: 'session-1',
      roundNumber: 1,
      phase: 'discuss',
      pointValue: 1,
      isTiebreaker: false,
      bankItemId: 'clf:1',
      questionJson: '{"stem":"Q","options":["A","B"],"type":"single_select"}',
      keyJson: '{"correctDisplayedIndexes":[0],"correctAnswerTexts":["A"],"explanation":"E"}',
    })
    await assert.rejects(
      () =>
        submitJeopardyAnswer(studentIdentity('student-a'), {
          sessionId: 'session-1',
          answerIndexesJson: '[0]',
        }),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'ANSWERS_LOCKED',
    )
  })
})

test('attack 5: server uses identity sub only for submit and missed review', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem, {
      status: 'active',
      phase: 'open',
      currentRound: 1,
      stateVersion: 2,
    })
    seedParticipant(mem, {
      sessionId: 'session-1',
      studentSub: 'student-a',
      displayName: 'Alex',
      score: 0,
      currentStreak: 0,
      bestStreak: 0,
    })
    mem.rounds.set('session-1#1', {
      sessionId: 'session-1',
      roundNumber: 1,
      phase: 'open',
      pointValue: 1,
      isTiebreaker: false,
      bankItemId: 'clf:1',
      questionJson: '{"stem":"Q","options":["A","B"],"type":"single_select"}',
      keyJson: '{"correctDisplayedIndexes":[0],"correctAnswerTexts":["A"],"explanation":"E"}',
      roundEndsAt: new Date(Date.now() + 60_000).toISOString(),
    })
    await assert.rejects(
      () =>
        submitJeopardyAnswer(studentIdentity('student-b'), {
          sessionId: 'session-1',
          answerIndexesJson: '[0]',
          studentSub: 'student-a',
        } as Record<string, unknown>),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'NOT_ON_ROSTER',
    )
    await assert.rejects(
      () => getJeopardyMissedReview(studentIdentity('student-a'), 'session-1'),
      /after the game finishes/,
    )
  })
})

test('attack 6: join brute force rate limits and finished matches unknown code', async () => {
  await withMemory(async (mem) => {
    const attacker = 'brute-sub'
    let unknownCode: JeopardyError | null = null
    try {
      await joinJeopardySession(studentIdentity(attacker), 'ZZZZZZ')
    } catch (error) {
      if (error instanceof JeopardyError) unknownCode = error
    }
    assert.equal(unknownCode?.code, 'SESSION_NOT_FOUND')

    seedLobbySession(mem, {
      status: 'finished',
      phase: 'finished',
      joinCode: 'OLDGAME',
    })
    let finishedCode: JeopardyError | null = null
    try {
      await joinJeopardySession(studentIdentity('another'), 'OLDGAME')
    } catch (error) {
      if (error instanceof JeopardyError) finishedCode = error
    }
    assert.equal(finishedCode?.code, 'SESSION_NOT_FOUND')
    assert.equal(unknownCode?.code, finishedCode?.code)

    for (let i = 0; i < JOIN_RATE_LIMIT_MAX; i += 1) {
      await assert.rejects(() => joinJeopardySession(studentIdentity(attacker), 'NOPE00'))
    }
    await assert.rejects(
      () => joinJeopardySession(studentIdentity(attacker), 'NOPE00'),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'RATE_LIMITED',
    )
  })
})

test('attack 7: students cannot tamper setup or call host advance/rename', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem, { status: 'active', phase: 'setup', stateVersion: 2 })
    seedParticipant(mem, {
      sessionId: 'session-1',
      studentSub: 'student-a',
      displayName: 'Alex',
      score: 0,
      currentStreak: 0,
      bestStreak: 0,
    })
    await assert.rejects(
      () =>
        setJeopardyRoundSetup(studentIdentity('student-a'), {
          sessionId: 'session-1',
          domainNumber: 1,
          tierIndex: 0,
          pointValue: 99,
          expectedStateVersion: 2,
        }),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'FORBIDDEN',
    )
    await assert.rejects(
      () =>
        advanceJeopardySession(studentIdentity('student-a'), {
          sessionId: 'session-1',
          action: 'open',
          expectedStateVersion: 2,
        }),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'FORBIDDEN',
    )
    await assert.rejects(
      () =>
        renameJeopardyParticipant(studentIdentity('student-a'), {
          sessionId: 'session-1',
          studentSub: 'student-a',
          displayName: 'Hacked',
          expectedStateVersion: 2,
        }),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'FORBIDDEN',
    )
  })
})

test('attack 8: non-host staff cannot control another session; host cannot join as player', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem)
    await assert.rejects(
      () => joinJeopardySession(hostIdentity(), 'ABCDEF'),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'HOST_CANNOT_PLAY',
    )
    const event = await joinJeopardySession(
      { sub: 'reviewer-2', groups: ['bank-reviewers'] },
      'ABCDEF',
    )
    assert.equal(event.eventType, 'player_joined')
    seedLobbySession(mem, { status: 'active', phase: 'setup', stateVersion: 1 })
    await assert.rejects(
      () =>
        advanceJeopardySession(
          { sub: 'reviewer-2', groups: ['bank-reviewers'] },
          {
            sessionId: 'session-1',
            action: 'open',
            expectedStateVersion: 1,
          },
        ),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'FORBIDDEN',
    )
  })
})

test('attack 9: subscription events stay thin before reveal', () => {
  const event = sessionEvent(
    {
      id: 'session-1',
      joinCode: 'ABCDEF',
      hostSub: 'host',
      cert: 'clf',
      status: 'active',
      phase: 'open',
      stateVersion: 7,
      createdAt: new Date().toISOString(),
      usedBankItemIdsJson: '[]',
    },
  'round_opened',
  )
  assert.deepEqual(Object.keys(event).sort(), [
    'eventType',
    'phase',
    'sessionId',
    'stateVersion',
  ])
  assert.equal(JSON.stringify(event).includes('correctAnswerTexts'), false)
  assert.equal(JSON.stringify(event).includes('explanation'), false)
})

test('attack 10: Jeopardy models are closed and no GSI query bypass', () => {
  const source = readDataResource()
  for (const model of [
    'JeopardySession',
    'JeopardyJoinCode',
    'JeopardyParticipant',
    'JeopardyRound',
    'JeopardySubmission',
  ]) {
    assert.match(
      source,
      new RegExp(
        `${model}:[\\s\\S]*?disableOperations\\(\\['queries', 'mutations', 'subscriptions'\\]\\)`,
      ),
    )
  }
  assert.equal(source.includes('listJeopardySubmissionsByStudentRound'), false)
  const submissionBlock = source.match(/JeopardySubmission:[\s\S]*?},\n/)?.[0] ?? ''
  assert.equal(submissionBlock.includes('queryField'), false)
})