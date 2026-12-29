import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  commitTimerDraft,
  mergeJeopardyTimerSettings,
  resyncLastCommittedTimerDuration,
  sanitizeTimerDraft,
} from './timerDraft.ts'

test('sanitizeTimerDraft keeps digits only', () => {
  assert.equal(sanitizeTimerDraft('15'), '15')
  assert.equal(sanitizeTimerDraft('1a5s'), '15')
  assert.equal(sanitizeTimerDraft(''), '')
  assert.equal(sanitizeTimerDraft(' 20 '), '20')
})

test('commitTimerDraft accepts a typed 15', () => {
  assert.equal(commitTimerDraft('1', 60), 10)
  assert.equal(commitTimerDraft('15', 60), 15)
})

test('commitTimerDraft restores fallback when draft is empty or invalid', () => {
  assert.equal(commitTimerDraft('', 60), 60)
  assert.equal(commitTimerDraft('abc', 45), 45)
})

test('commitTimerDraft clamps below min and above max', () => {
  assert.equal(commitTimerDraft('9', 60), 10)
  assert.equal(commitTimerDraft('601', 60), 600)
})

test('mergeJeopardyTimerSettings keeps a just-saved 15 when toggling the timer', () => {
  const afterDuration = mergeJeopardyTimerSettings(
    { timerEnabled: true, timerDurationSec: 60 },
    { timerDurationSec: 15 },
  )
  assert.deepEqual(afterDuration, { timerEnabled: true, timerDurationSec: 15 })
  assert.deepEqual(
    mergeJeopardyTimerSettings(afterDuration, { timerEnabled: false }),
    { timerEnabled: false, timerDurationSec: 15 },
  )
})

test('resyncLastCommittedTimerDuration follows a rolled-back save unless editing', () => {
  assert.equal(resyncLastCommittedTimerDuration(false, 15, 60), 60)
  assert.equal(resyncLastCommittedTimerDuration(true, 15, 60), 15)
})
