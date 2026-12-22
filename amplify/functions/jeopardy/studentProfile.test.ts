import assert from 'node:assert/strict'
import { test } from 'node:test'
import { latestPreferredNameFromRows } from './studentProfile.ts'

test('latestPreferredNameFromRows picks the newest non-empty profile row', () => {
  assert.equal(
    latestPreferredNameFromRows([
      { preferredName: 'Old', updatedAt: '2026-01-01T00:00:00.000Z' },
      { preferredName: 'New', updatedAt: '2026-06-01T00:00:00.000Z' },
    ]),
    'New',
  )
})