import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  aggregateScore,
  missedQuizCount,
  weeklyClassAverage,
} from './progress.ts'
import { resultTtlEpoch } from './constants.ts'
import { seededShuffle } from './shuffle.ts'

test('class average ignores absences', () => {
  const avg = weeklyClassAverage([
    { studentSub: 'a', correct: 12, total: 12, percent: 100, submitted: true },
    { studentSub: 'b', correct: 0, total: 12, percent: 0, submitted: false },
  ])
  assert.equal(avg, 100)
})

test('aggregate uses submitted quizzes only', () => {
  const score = aggregateScore([
    { studentSub: 'a', week: 7, correct: 9, total: 12, submitted: true },
    { studentSub: 'a', week: 8, correct: 0, total: 12, submitted: false },
  ])
  assert.equal(score.correct, 9)
  assert.equal(score.total, 12)
  assert.equal(score.quizzesTaken, 1)
})

test('missed quizzes are a count, not a zero', () => {
  assert.equal(missedQuizCount([7, 8, 9], [7, 9]), 1)
})

test('results expire 90 days after 30 June 2027', () => {
  assert.equal(resultTtlEpoch('2027-06-30'), Math.floor(Date.parse('2027-09-28T23:59:59.000Z') / 1000))
})

test('the same seed keeps the same order', () => {
  const items = ['a', 'b', 'c', 'd']
  assert.deepEqual(seededShuffle(items, 'student-1'), seededShuffle(items, 'student-1'))
})
