import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  computeRoundEndsAt,
  isPastRoundDeadline,
  isRoundTimerPaused,
  isRoundTimerRunning,
} from './timer.ts'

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