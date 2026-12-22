import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JeopardyError } from '../../../shared/jeopardy/errors.ts'
import { JOIN_RATE_LIMIT_MAX } from '../../../shared/jeopardy/constants.ts'
import { joinJeopardySession } from './createJoin.ts'
import {
  hostIdentity,
  seedLobbySession,
  seedParticipant,
  seedStudentProfile,
  studentIdentity,
  withMemory,
} from './testHarness.ts'
import { incrementFailedJoin } from './repo.ts'

test('host cannot join own session as a player', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem)
    await assert.rejects(
      () => joinJeopardySession(hostIdentity(), 'ABCDEF'),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'HOST_CANNOT_PLAY',
    )
  })
})

test('join uses CodePlatoonIDC cognito:username when SAML omits names', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem)
    await joinJeopardySession(
      {
        sub: 'federated-sub',
        username: 'codeplatoonidc_eden',
        claims: {
          email: 'ekmckenzie26@gmail.com',
          'cognito:username': 'codeplatoonidc_eden',
          identities:
            '[{"userId":"eden","providerName":"CodePlatoonIDC","providerType":"SAML"}]',
        },
      },
      'ABCDEF',
    )
    const row = mem.participants.get(mem.participantKey('session-1', 'federated-sub'))
    assert.equal(row?.displayName, 'Eden')
  })
})

test('join prefers StudentProfile.preferredName over Cognito claims', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem)
    seedStudentProfile(mem, 'student-a', 'My Settings Name')
    await joinJeopardySession(
      {
        sub: 'student-a',
        username: 'student-a',
        claims: { given_name: 'Ignored', 'cognito:username': 'codeplatoonidc_eden' },
      },
      'ABCDEF',
    )
    const row = mem.participants.get(mem.participantKey('session-1', 'student-a'))
    assert.equal(row?.displayName, 'My Settings Name')
  })
})

test('join accepts a student-provided displayName in the lobby', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem)
    await joinJeopardySession(studentIdentity('student-a'), 'ABCDEF', 'Captain Alex')
    const row = mem.participants.get(mem.participantKey('session-1', 'student-a'))
    assert.equal(row?.displayName, 'Captain Alex')
  })
})

test('join uses SAML/Cognito name claims for displayName', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem)
    await joinJeopardySession(
      {
        sub: 'student-saml',
        claims: { name: 'Jordan Smith', email: 'jordan@school.edu' },
      },
      'ABCDEF',
    )
    const row = mem.participants.get(
      mem.participantKey('session-1', 'student-saml'),
    )
    assert.equal(row?.displayName, 'Jordan')
  })
})

test('non-host bank-reviewer can join lobby as a player', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem)
    const event = await joinJeopardySession(
      { sub: 'reviewer-2', groups: ['bank-reviewers'] },
      'ABCDEF',
    )
    assert.equal(event.eventType, 'player_joined')
    const row = mem.participants.get(mem.participantKey('session-1', 'reviewer-2'))
    assert.ok(row)
    assert.equal(row?.studentSub, 'reviewer-2')
  })
})

test('co-host of session cannot join as a player', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem, {
      coHostSubsJson: JSON.stringify(['co-host-sub']),
    })
    await assert.rejects(
      () =>
        joinJeopardySession(
          { sub: 'co-host-sub', groups: ['bank-reviewers'] },
          'ABCDEF',
        ),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'HOST_CANNOT_PLAY',
    )
  })
})

test('late joiner receives ROSTER_LOCKED after start', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem, {
      phase: 'setup',
      status: 'active',
      rosterLockedAt: new Date().toISOString(),
    })
    await assert.rejects(
      () => joinJeopardySession(studentIdentity('late-student'), 'ABCDEF'),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'ROSTER_LOCKED',
    )
  })
})

test('rejoin does not reset participant score', async () => {
  await withMemory(async (mem) => {
    seedLobbySession(mem)
    seedParticipant(mem, {
      sessionId: 'session-1',
      studentSub: 'student-a',
      displayName: 'Alex',
      score: 7,
      currentStreak: 2,
      bestStreak: 2,
    })
    await joinJeopardySession(studentIdentity('student-a'), 'ABCDEF')
    const row = mem.participants.get(mem.participantKey('session-1', 'student-a'))
    assert.equal(row?.score, 7)
    assert.equal(row?.currentStreak, 2)
  })
})

test('failed join codes are rate limited', async () => {
  await withMemory(async () => {
    const sub = 'student-rate'
    const now = Date.now()
    for (let i = 0; i < JOIN_RATE_LIMIT_MAX; i += 1) {
      await incrementFailedJoin(sub, now)
    }
    await assert.rejects(
      () => joinJeopardySession(studentIdentity(sub), 'ZZZZZZ'),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'RATE_LIMITED',
    )
  })
})