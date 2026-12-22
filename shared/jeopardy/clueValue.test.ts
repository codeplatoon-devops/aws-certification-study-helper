import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  formatJeopardyDollars,
  formatJeopardyScoreDelta,
  resolveRoundClueValue,
  tierClueDollars,
} from './clueValue.ts'

test('tierClueDollars maps tile index to dollars with optional double', () => {
  assert.equal(tierClueDollars(0, false), 100)
  assert.equal(tierClueDollars(2, false), 300)
  assert.equal(tierClueDollars(4, true), 1000)
})

test('resolveRoundClueValue prefers clueValue and legacy multiplier fallback', () => {
  assert.equal(resolveRoundClueValue({ clueValue: 500, pointValue: 1 }), 500)
  assert.equal(resolveRoundClueValue({ pointValue: 2 }), 200)
  assert.equal(
    resolveRoundClueValue({ pointValue: 1, isTiebreaker: true }),
    0,
  )
})

test('score delta formatting shows dollars', () => {
  assert.equal(formatJeopardyScoreDelta(400), '+$400')
  assert.equal(formatJeopardyScoreDelta(0), '$0')
  assert.equal(formatJeopardyDollars(1200), '$1,200')
})