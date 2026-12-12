import assert from 'node:assert/strict'
import { test } from 'node:test'
import { attemptDate } from './attemptDate.ts'

test('attemptDate returns null for empty and invalid values', () => {
  assert.equal(attemptDate(null), null)
  assert.equal(attemptDate(undefined), null)
  assert.equal(attemptDate(''), null)
  assert.equal(attemptDate('not-a-date'), null)
})

test('attemptDate parses an ISO timestamp', () => {
  const date = attemptDate('2026-12-12T20:54:00.000Z')
  assert.ok(date)
  assert.equal(date.toISOString(), '2026-12-12T20:54:00.000Z')
})
