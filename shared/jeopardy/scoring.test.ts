import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  mainRoundRevealOutcome,
  tiebreakerRevealOutcome,
  voidRoundParticipantPatch,
} from './scoring.ts'

test('main round awards clue dollars and streak', () => {
  const out = mainRoundRevealOutcome({
    correct: true,
    submitted: true,
    clueValue: 400,
    currentStreak: 2,
    bestStreak: 2,
  })
  assert.deepEqual(out, {
    pointsAwarded: 400,
    scoreDelta: 400,
    currentStreak: 3,
    bestStreak: 3,
    lastRoundDelta: 400,
  })
})

test('missed answer resets streak', () => {
  const out = mainRoundRevealOutcome({
    correct: false,
    submitted: false,
    clueValue: 300,
    currentStreak: 4,
    bestStreak: 4,
  })
  assert.equal(out.currentStreak, 0)
  assert.equal(out.lastRoundDelta, 0)
})

test('tiebreaker leaves streak intact', () => {
  const out = tiebreakerRevealOutcome({ currentStreak: 3, bestStreak: 5 })
  assert.equal(out.currentStreak, 3)
  assert.equal(out.bestStreak, 5)
  assert.equal(out.scoreDelta, 0)
})

test('void round does not change streak', () => {
  const out = voidRoundParticipantPatch({ currentStreak: 2, bestStreak: 4 })
  assert.equal(out.currentStreak, 2)
  assert.equal(out.pointsAwarded, 0)
})