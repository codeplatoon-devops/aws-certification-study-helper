import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { createJeopardySession } from './createJoin.ts'
import { joinJeopardySession } from './createJoin.ts'
import { getJeopardyState, submitJeopardyAnswer } from './gameplay.ts'
import {
  createJeopardyTournament,
  claimTournamentRoom,
  createTournamentRoom,
  getJeopardyTournament,
  computeTournamentQualifiers,
  openTournamentFinals,
} from './tournament.ts'
import { hostIdentity, studentIdentity, withMemory } from './testHarness.ts'
import { memoryJeopardyBackend } from './memoryBackend.ts'
import { pickMirroredBankForCell } from './domainBoard.ts'
import { HEAT_ROOM_CAPACITY_ERROR } from './createJoin.ts'
import { JeopardyError } from '../../../shared/jeopardy/errors.ts'
import type { TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb'
import * as repo from './repo.ts'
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
    const hubStudent = await getJeopardyTournament(studentIdentity('alice'), tournamentId)
    assert.equal(hubStudent.viewerIsLeadHost, false)
    const hubLead = await getJeopardyTournament(host, tournamentId)
    assert.equal(hubLead.viewerIsLeadHost, true)
    assert.equal(hubStudent.heatRooms.length, 2)
    assert.ok(hubStudent.aggregateLeaderboard.length >= 3)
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
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'FORBIDDEN',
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
  const pick1 = pickMirroredBankForCell(items, 'clf', 'abc123', 1, 0, 1)
  const pick2 = pickMirroredBankForCell(items, 'clf', 'abc123', 1, 0, 1)
  assert.equal(pick1?.id, pick2?.id)

  const used = new Set<string>(['b1'])
  const pick3 = pickMirroredBankForCell(items, 'clf', 'abc123', 1, 0, 1, used)
  assert.equal(pick3?.id, 'b2')
})

test('TA can claim an unassigned heat room', async () => {
  await withMemory(async () => {
    const host = hostIdentity('lead-claim')
    const ta = hostIdentity('ta-claim')
    const created = await createJeopardyTournament(host, {
      title: 'Claim test',
      cert: 'clf',
      advancePerRoom: 1,
      roomCount: 2,
    })
    const tournamentId = created.tournamentId as string
    const room = await createTournamentRoom(host, {
      tournamentId,
      roomLabel: 'Unclaimed',
    })
    const hubBefore = await getJeopardyTournament(ta, tournamentId)
    const heat = hubBefore.heatRooms.find((r) => r.sessionId === room.sessionId)
    assert.ok(heat)
    assert.equal(heat.taClaimed, false)
    await claimTournamentRoom(ta, {
      tournamentId,
      sessionId: room.sessionId as string,
    })
    const hubAfter = await getJeopardyTournament(ta, tournamentId)
    const claimed = hubAfter.heatRooms.find((r) => r.sessionId === room.sessionId)
    assert.ok(claimed)
    assert.equal(claimed.taClaimed, true)
    assert.equal(claimed.taSub, 'ta-claim')
  })
})

test('lead host cannot claim an unassigned heat room', async () => {
  await withMemory(async () => {
    const host = hostIdentity('lead-only')
    const created = await createJeopardyTournament(host, {
      title: 'Lead claim',
      cert: 'clf',
      advancePerRoom: 1,
      roomCount: 2,
    })
    const tournamentId = created.tournamentId as string
    const room = await createTournamentRoom(host, {
      tournamentId,
      roomLabel: 'For TA',
    })
    await assert.rejects(
      () =>
        claimTournamentRoom(host, {
          tournamentId,
          sessionId: room.sessionId as string,
        }),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'FORBIDDEN',
    )
  })
})

test('TA cannot steal a heat room already claimed by another TA', async () => {
  await withMemory(async () => {
    const host = hostIdentity('lead-steal')
    const taOne = hostIdentity('ta-one')
    const taTwo = hostIdentity('ta-two')
    const created = await createJeopardyTournament(host, {
      title: 'Steal test',
      cert: 'clf',
      advancePerRoom: 1,
      roomCount: 2,
    })
    const tournamentId = created.tournamentId as string
    const room = await createTournamentRoom(host, {
      tournamentId,
      roomLabel: 'Room A',
      taSub: 'ta-one',
    })
    await assert.rejects(
      () =>
        claimTournamentRoom(taTwo, {
          tournamentId,
          sessionId: room.sessionId as string,
        }),
      (error: unknown) =>
        error instanceof JeopardyError && error.code === 'FORBIDDEN',
    )
  })
})

test('createTournamentRoom reports capacity only when tournament is full', async () => {
  await withMemory(async () => {
    const host = hostIdentity('lead-capacity')
    const created = await createJeopardyTournament(host, {
      title: 'Capacity',
      cert: 'clf',
      advancePerRoom: 1,
      roomCount: 1,
    })
    const tournamentId = created.tournamentId as string
    await createTournamentRoom(host, {
      tournamentId,
      roomLabel: 'Room 1',
    })
    await assert.rejects(
      () =>
        createTournamentRoom(host, {
          tournamentId,
          roomLabel: 'Room 2',
        }),
      (error: unknown) => {
        assert.equal(
          error instanceof Error ? error.message : String(error),
          HEAT_ROOM_CAPACITY_ERROR,
        )
        return true
      },
    )
  })
})

// repo.transact cannot be re-mocked after the memory harness loads in this Node test runner.
test.skip('createTournamentRoom does not remap throttling to capacity error', async () => {
  await withMemory(async () => {
    const host = hostIdentity('lead-throttle')
    const created = await createJeopardyTournament(host, {
      title: 'Throttle',
      cert: 'clf',
      advancePerRoom: 1,
      roomCount: 3,
    })
    const tournamentId = created.tournamentId as string
    const throttle = Object.assign(new Error('Rate exceeded'), {
      name: 'ProvisionedThroughputExceededException',
    })
    const originalTransact = repo.transact
    const transactSpy = mock.method(
      repo,
      'transact',
      async (input: TransactWriteCommandInput) => {
      const touchesHeatCapacity = input.TransactItems?.some(
        (item: NonNullable<TransactWriteCommandInput['TransactItems']>[number]) =>
          'Update' in item &&
          Boolean(item.Update?.TableName?.includes('Tournament')) &&
          Boolean(item.Update?.ConditionExpression?.includes('heatRoomsOpened')),
      )
      if (touchesHeatCapacity) throw throttle
      return originalTransact(input)
    },
    )
    try {
      await assert.rejects(
        () =>
          createTournamentRoom(host, {
            tournamentId,
            roomLabel: 'Room A',
          }),
        (error: unknown) => {
          assert.notEqual(
            error instanceof Error ? error.message : String(error),
            HEAT_ROOM_CAPACITY_ERROR,
          )
          assert.equal(
            (error as Error).name,
            'ProvisionedThroughputExceededException',
          )
          return true
        },
      )
    } finally {
      transactSpy.mock.restore()
    }
  })
})

test('standalone session create regression', async () => {
  await withMemory(async () => {
    const event = await createJeopardySession(hostIdentity(), 'clf')
    assert.ok(event.sessionId)
    const state = await getJeopardyState(hostIdentity(), event.sessionId)
    assert.equal(state.roomRole, 'standalone')
  })
})