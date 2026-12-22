import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  normalizeTournamentAdvancePerRoom,
  normalizeTournamentRoomCount,
  TOURNAMENT_ADVANCE_PER_ROOM_DEFAULT,
  TOURNAMENT_ROOM_COUNT_DEFAULT,
} from './tournamentCreateOptions.ts'

test('normalizeTournamentAdvancePerRoom clamps to 1–10', () => {
  assert.equal(normalizeTournamentAdvancePerRoom(0), 1)
  assert.equal(normalizeTournamentAdvancePerRoom(2), 2)
  assert.equal(normalizeTournamentAdvancePerRoom(99), 10)
  assert.equal(normalizeTournamentAdvancePerRoom(NaN), TOURNAMENT_ADVANCE_PER_ROOM_DEFAULT)
})

test('normalizeTournamentRoomCount clamps to 1–12', () => {
  assert.equal(normalizeTournamentRoomCount(0), 1)
  assert.equal(normalizeTournamentRoomCount(4), 4)
  assert.equal(normalizeTournamentRoomCount(20), 12)
  assert.equal(normalizeTournamentRoomCount(NaN), TOURNAMENT_ROOM_COUNT_DEFAULT)
})