import assert from 'node:assert/strict'
import { test } from 'node:test'
import { appendJeopardyFlagToNotes, parseReviewFlagJson } from './bankFlag.ts'

test('parseReviewFlagJson round-trips', () => {
  const flag = {
    note: 'Ambiguous stem',
    flaggedAt: '2026-01-01T00:00:00.000Z',
    flaggedBy: 'host-1',
    sessionId: 'sess',
    roundNumber: 3,
  }
  const parsed = parseReviewFlagJson(JSON.stringify(flag))
  assert.deepEqual(parsed, flag)
})

test('appendJeopardyFlagToNotes preserves prior notes', () => {
  const next = appendJeopardyFlagToNotes('Existing', {
    note: 'Typo',
    flaggedAt: 't',
    flaggedBy: 'h',
    sessionId: 's',
    roundNumber: 1,
  })
  assert.match(next, /^Existing/)
  assert.match(next, /JeopardyReview/)
})