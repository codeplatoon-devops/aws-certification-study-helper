import assert from 'node:assert/strict'
import { test } from 'node:test'
import { tiebreakSubsAfterReveal } from './tiebreakResolve.ts'

test('exactly one correct eligible student is the sole winner', () => {
  const result = tiebreakSubsAfterReveal(['a', 'b', 'c'], ['b'])
  assert.equal(result.soleWinner, 'b')
  assert.deepEqual(result.remaining, [])
})

test('two or more correct narrows to those who answered right', () => {
  const result = tiebreakSubsAfterReveal(['a', 'b', 'c'], ['a', 'c'])
  assert.equal(result.soleWinner, null)
  assert.deepEqual(result.remaining, ['a', 'c'])
})

test('zero correct repeats the same eligible set', () => {
  const result = tiebreakSubsAfterReveal(['a', 'b'], [])
  assert.equal(result.soleWinner, null)
  assert.deepEqual(result.remaining, ['a', 'b'])
})

test('all correct narrows to everyone who answered right', () => {
  const result = tiebreakSubsAfterReveal(['a', 'b'], ['a', 'b'])
  assert.equal(result.soleWinner, null)
  assert.deepEqual(result.remaining, ['a', 'b'])
})