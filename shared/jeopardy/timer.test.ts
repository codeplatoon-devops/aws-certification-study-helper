import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  clampJeopardyTimerDurationSec,
  computeRoundEndsAt,
  formatCountdownMmSs,
  isPastRoundDeadline,
  sessionTimerConfig,
} from './timer.ts'

test('clampJeopardyTimerDurationSec enforces bounds', () => {
  assert.equal(clampJeopardyTimerDurationSec(5), 10)
  assert.equal(clampJeopardyTimerDurationSec(60), 60)
  assert.equal(clampJeopardyTimerDurationSec(9999), 600)
})

test('sessionTimerConfig defaults timer on at 60s', () => {
  assert.deepEqual(sessionTimerConfig({}), {
    timerEnabled: true,
    timerDurationSec: 60,
  })
})

test('computeRoundEndsAt and isPastRoundDeadline', () => {
  const ends = computeRoundEndsAt('2026-01-01T00:00:00.000Z', 60)
  assert.equal(ends, '2026-01-01T00:01:00.000Z')
  assert.equal(isPastRoundDeadline(ends, Date.parse('2026-01-01T00:00:30.000Z')), false)
  assert.equal(isPastRoundDeadline(ends, Date.parse('2026-01-01T00:01:01.000Z')), true)
})

test('formatCountdownMmSs', () => {
  assert.equal(formatCountdownMmSs(65_000), '1:05')
  assert.equal(formatCountdownMmSs(500), '0:01')
})