import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import {
  logTimer,
  logTimerFailure,
  setTimerLogSink,
  type TimerLogRecord,
} from './timerLog.ts'

afterEach(() => {
  setTimerLogSink(null)
})

test('logTimer records function, event, and duration without throwing', () => {
  const records: TimerLogRecord[] = []
  setTimerLogSink((record) => {
    records.push(record)
  })
  logTimer('info', 'persistTimerSettings', 'saved', {
    sessionId: 'sess-1',
    timerDurationSec: 15,
  })
  assert.equal(records.length, 1)
  assert.equal(records[0]?.fn, 'persistTimerSettings')
  assert.equal(records[0]?.event, 'saved')
  assert.equal(records[0]?.fields?.timerDurationSec, 15)
})

test('logTimerFailure captures the runtime error message', () => {
  const records: TimerLogRecord[] = []
  setTimerLogSink((record) => {
    records.push(record)
  })
  logTimerFailure('startRoundTimer', new Error('Timer is disabled for this session'), {
    sessionId: 'sess-2',
  })
  assert.equal(records[0]?.level, 'error')
  assert.equal(records[0]?.event, 'failed')
  assert.equal(records[0]?.fields?.message, 'Timer is disabled for this session')
})

test('a throwing sink cannot break timer logging', () => {
  setTimerLogSink(() => {
    throw new Error('sink down')
  })
  assert.doesNotThrow(() => {
    logTimer('warn', 'clampJeopardyTimerDurationSec', 'clamped', { input: 9, clamped: 10 })
  })
})
