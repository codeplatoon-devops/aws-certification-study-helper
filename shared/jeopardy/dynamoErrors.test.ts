import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  isConditionalCheckFailed,
  isTransactItemConditionalFailure,
} from './dynamoErrors.ts'

test('isConditionalCheckFailed detects memory backend message', () => {
  assert.equal(isConditionalCheckFailed(new Error('ConditionalCheckFailed')), true)
})

test('isConditionalCheckFailed ignores validation-only transaction cancel', () => {
  const error = {
    name: 'TransactionCanceledException',
    message: 'Transaction cancelled, please refer cancellation reasons for specific reasons',
    CancellationReasons: [{ Code: 'ValidationError' }],
  }
  assert.equal(isConditionalCheckFailed(error), false)
})

test('isConditionalCheckFailed detects conditional transaction cancel', () => {
  const error = {
    name: 'TransactionCanceledException',
    CancellationReasons: [{ Code: 'None' }, { Code: 'ConditionalCheckFailed' }],
  }
  assert.equal(isConditionalCheckFailed(error), true)
})

test('isTransactItemConditionalFailure isolates failing transact item', () => {
  const error = {
    CancellationReasons: [
      { Code: 'None' },
      { Code: 'ConditionalCheckFailed' },
      { Code: 'None' },
    ],
  }
  assert.equal(isTransactItemConditionalFailure(error, 1), true)
  assert.equal(isTransactItemConditionalFailure(error, 2), false)
})