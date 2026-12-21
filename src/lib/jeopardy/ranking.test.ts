import assert from 'node:assert/strict'
import { test } from 'node:test'
import { rankStandings } from './ranking.ts'

test('competition ranking uses T- prefix for ties and name sort', () => {
  const ranked = rankStandings([
    { displayName: 'Zoe', score: 10, currentStreak: 0, bestStreak: 0, lastRoundDelta: 0, isYou: false },
    { displayName: 'Amy', score: 10, currentStreak: 0, bestStreak: 0, lastRoundDelta: 0, isYou: false },
    { displayName: 'Ben', score: 8, currentStreak: 0, bestStreak: 0, lastRoundDelta: 0, isYou: false },
    { displayName: 'Cal', score: 12, currentStreak: 0, bestStreak: 0, lastRoundDelta: 0, isYou: true },
  ])
  assert.deepEqual(
    ranked.map((row) => [row.displayName, row.rankLabel]),
    [
      ['Cal', '1'],
      ['Amy', 'T-2'],
      ['Zoe', 'T-2'],
      ['Ben', '4'],
    ],
  )
})