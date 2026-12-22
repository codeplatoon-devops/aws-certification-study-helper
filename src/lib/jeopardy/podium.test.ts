import assert from 'node:assert/strict'
import { test } from 'node:test'
import { accuracyPercent, buildPodiumSlots } from './podium.ts'
import type { JeopardyStanding } from './types.ts'

const base = (overrides: Partial<JeopardyStanding>): JeopardyStanding => ({
  displayName: 'P',
  score: 0,
  currentStreak: 0,
  bestStreak: 0,
  lastRoundDelta: 0,
  isYou: false,
  ...overrides,
})

test('buildPodiumSlots handles ties on second place', () => {
  const slots = buildPodiumSlots([
    base({ displayName: 'A', score: 10 }),
    base({ displayName: 'B', score: 8 }),
    base({ displayName: 'C', score: 8 }),
    base({ displayName: 'D', score: 3 }),
  ])
  assert.equal(slots.length, 3)
  assert.equal(slots[0]?.place, 1)
  assert.equal(slots[1]?.players.length, 2)
  assert.equal(slots[2]?.place, 3)
})

test('accuracyPercent', () => {
  assert.equal(accuracyPercent(base({ roundsAnswered: 4, roundsCorrect: 3 })), 75)
  assert.equal(accuracyPercent(base({})), null)
})