import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JeopardyError } from './errors.ts'
import { assertJoinRateAllowed, nextFailedJoinState } from './rateLimit.ts'

test('failed join count resets after the window', () => {
  const first = nextFailedJoinState(null, 0)
  assert.equal(first.failedCount, 1)
  const inside = nextFailedJoinState(
    { failedCount: 5, windowStartMs: 0 },
    5 * 60 * 1000,
  )
  assert.equal(inside.failedCount, 6)
  const reset = nextFailedJoinState(
    { failedCount: 9, windowStartMs: 0 },
    11 * 60 * 1000,
  )
  assert.equal(reset.failedCount, 1)
  assert.equal(reset.windowStartMs, 11 * 60 * 1000)
})

test('eleventh failure in window is rate limited', () => {
  assert.throws(() => assertJoinRateAllowed(11), JeopardyError)
})