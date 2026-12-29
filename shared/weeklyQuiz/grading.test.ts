import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gradeByOptionId, scoreReleasedQuiz } from './grading.ts'
import type { FrozenQuizQuestion } from './types.ts'

const question: FrozenQuizQuestion = {
  id: 'q1',
  prompt: 'Which comparison is true?',
  options: [
    { id: 'opt-1', text: 'a == b' },
    { id: 'opt-2', text: 'a != b' },
  ],
  correctOptionId: 'opt-2',
  explanations: { 'opt-1': 'equal', 'opt-2': 'not equal' },
  sourceFile: 'day.md',
  day: 'day01',
  topic: 'compare',
}

test('option ids keep punctuation-only answers distinct', () => {
  assert.equal(gradeByOptionId('opt-2', question), true)
  assert.equal(gradeByOptionId('opt-1', question), false)
  assert.equal(gradeByOptionId('', question), false)
})

test('unanswered questions count as incorrect', () => {
  const score = scoreReleasedQuiz([question], {})
  assert.deepEqual(score, { correct: 0, total: 1, percent: 0 })
})

test('voided questions leave the score', () => {
  const score = scoreReleasedQuiz([question], { q1: 'opt-2' }, new Set(['q1']))
  assert.deepEqual(score, { correct: 0, total: 0, percent: 0 })
})
