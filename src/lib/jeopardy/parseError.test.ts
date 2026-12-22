import assert from 'node:assert/strict'
import { test } from 'node:test'
import { jeopardyErrorLabel, parseJeopardyError } from './parseError.ts'

test('parseJeopardyError recognizes HOST_CANNOT_PLAY', () => {
  assert.equal(parseJeopardyError(new Error('HOST_CANNOT_PLAY')), 'HOST_CANNOT_PLAY')
})

test('jeopardyErrorLabel for HOST_CANNOT_PLAY is host-specific', () => {
  assert.match(jeopardyErrorLabel('HOST_CANNOT_PLAY'), /hosting/i)
})

test('parseJeopardyError maps DynamoDB transaction cancellation to STATE_VERSION_CONFLICT', () => {
  assert.equal(
    parseJeopardyError(
      new Error(
        'Transaction cancelled, please refer cancellation reasons for specific reasons [ConditionalCheckFailed]',
      ),
    ),
    'STATE_VERSION_CONFLICT',
  )
})