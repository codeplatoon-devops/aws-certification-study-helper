import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createJeopardySession } from './createJoin.ts'
import { joinJeopardySession } from './createJoin.ts'
import { getJeopardyState, submitJeopardyAnswer } from './gameplay.ts'
import {
  createJeopardyTournament,
  createTournamentRoom,
  getJeopardyTournament,
  computeTournamentQualifiers,
  openTournamentFinals,
} from './tournament.ts'
import { hostIdentity, studentIdentity, withMemory } from './testHarness.ts'
import { memoryJeopardyBackend } from './memoryBackend.ts'
import { cellRandom } from '../../../shared/jeopardy/deckSeed.ts'
import { pickBankForDomain } from './domainBoard.ts'
import type { StoredBankItem } from '../../../shared/bankReview.ts'

test('tournament flow: heats, leaderboard, qualifiers, finals spectator', async () => {
  await withMemory(async (mem) => {
    const host = hostIdentity('lead-host')
    const created = await createJeopardyTournament(host, {
      title: 'Foxtrot Finals',
      cert: 'clf',
      advancePerRoom: 1,
      roomCount: 2,
    })
    const tournamentId = created.tournamentId as string
    const room1 = await createTournamentRoom(host, {
      tournamentId,
      roomLabel: 'Room 1',
      taSub: 'ta-1',
    })
    const room2 = await createTournamentRoom(host, {
      tournamentId,
      roomLabel: 'Room 2',
      taSub: 'ta-2',
    })
    await joinJeopardySession(studentIdentity('alice'), room1.joinCode as string, 'Alice')
    await joinJeopardySession(studentIdentity('bob'), room1.joinCode as string, 'Bob')
    await joinJeopardySession(studentIdentity('carol'), room2.joinCode as string, 'Carol')
    const memBackend = memoryJeopardyBackend()!
    const sessionOne = memBackend.sessions.get(room1.sessionId as string)!
    const alice = memBackend.participants.get(`${room1.sessionId}#alice`)!
    const bob = memBackend.participants.get(`${room1.sessionId}#bob`)!
    const carol = memBackend.participants.get(`${room2.sessionId}#carol`)!
    memBackend.participants.set(`${room1.sessionId}#alice`, { ...alice, score: 500 })
    memBackend.participants.set(`${room1.sessionId}#bob`, { ...bob, score: 300 })
    memBackend.participants.set(`${room2.sessionId}#carol`, { ...carol, score: 800 })
    const hub = await getJeopardyTournament(studentIdentity('alice'), tournamentId)
    assert.equal(hub.heatRooms.length, 2)
    assert.ok(hub.aggregateLeaderboard.length >= 3)
    const qual = await computeTournamentQualifiers(host, tournamentId)
    assert.ok(qual.finalistSubs.includes('alice'))
    assert.ok(qual.finalistSubs.includes('carol'))
    const finals = await openTournamentFinals(host, tournamentId)
    await joinJeopardySession(studentIdentity('bob'), finals.joinCode as string)
    const bobView = await getJeopardyState(
      studentIdentity('bob'),
      finals.finalsSessionId as string,
    )
    assert.equal(bobView.viewerRole, 'spectator')
    assert.equal(bobView.mySubmissionStatus, 'watching')
    await assert.rejects(
      () =>
        submitJeopardyAnswer(studentIdentity('bob'), {
          sessionId: finals.finalsSessionId,
          answerIndexesJson: '[0]',
        }),
      /FORBIDDEN/,
    )
    const finalistView = await getJeopardyState(
      studentIdentity('alice'),
      finals.finalsSessionId as string,
    )
    assert.equal(finalistView.viewerRole, 'player')
    assert.equal(
      sessionOne.deckSeed,
      memBackend.tournaments.get(tournamentId)!.deckSeed,
    )
  })
})

test('mirrored deck uses same bank item for same cell', () => {
  const items: StoredBankItem[] = [
    {
      id: 'b1',
      cert: 'clf',
      stem: 'q1',
      options: ['a', 'b'],
      correctIndexes: [0],
      explanations: [''],
      multiSelect: false,
      tags: [],
      status: 'valid',
      domainNumber: 1,
    },
    {
      id: 'b2',
      cert: 'clf',
      stem: 'q2',
      options: ['a', 'b'],
      correctIndexes: [0],
      explanations: [''],
      multiSelect: false,
      tags: [],
      status: 'valid',
      domainNumber: 1,
    },
  ]
  const session = {
    id: 's',
    hostSub: 'h',
    cert: 'clf' as const,
    status: 'lobby' as const,
    phase: 'lobby' as const,
    stateVersion: 0,
    createdAt: '',
    usedBankItemIdsJson: '[]',
    deckSeed: 'abc123',
    deckMode: 'mirrored' as const,
  }
  const rng1 = cellRandom('abc123', 1, 0, 1)
  const rng2 = cellRandom('abc123', 1, 0, 1)
  const pick1 = pickBankForDomain(session, items, 1, rng1)
  const pick2 = pickBankForDomain(session, items, 1, rng2)
  assert.equal(pick1?.id, pick2?.id)
})

test('standalone session create regression', async () => {
  await withMemory(async () => {
    const event = await createJeopardySession(hostIdentity(), 'clf')
    assert.ok(event.sessionId)
    const state = await getJeopardyState(hostIdentity(), event.sessionId)
    assert.equal(state.roomRole, 'standalone')
  })
})