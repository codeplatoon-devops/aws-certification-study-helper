import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  clampJeopardyTimerDurationSec,
  computeRoundEndsAt,
  isPastRoundDeadline,
  isRoundTimerPaused,
  isRoundTimerRunning,
} from './timer.ts'

test('clampJeopardyTimerDurationSec keeps a 15 second classroom timer', () => {
  assert.equal(clampJeopardyTimerDurationSec(15), 15)
  assert.equal(clampJeopardyTimerDurationSec(9), 10)
  assert.equal(clampJeopardyTimerDurationSec(601), 600)
  assert.equal(clampJeopardyTimerDurationSec(Number.NaN), 60)
})

test('isRoundTimerPaused when timer enabled but roundEndsAt missing', () => {
  assert.equal(isRoundTimerPaused(true, 60, undefined), true)
  assert.equal(isRoundTimerPaused(true, 60, ''), true)
  assert.equal(isRoundTimerPaused(false, 60, undefined), false)
})

test('isRoundTimerRunning requires roundEndsAt', () => {
  const end = computeRoundEndsAt('2025-01-01T00:00:00.000Z', 60)
  assert.equal(isRoundTimerRunning(true, 60, end), true)
  assert.equal(isRoundTimerRunning(true, 60, undefined), false)
})

test('isPastRoundDeadline is false while paused', () => {
  assert.equal(isPastRoundDeadline(undefined), false)
})