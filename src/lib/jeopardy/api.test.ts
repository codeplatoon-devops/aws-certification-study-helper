import assert from 'node:assert/strict'
import { test } from 'node:test'

// Mirror the JSON parsing contract used by api.ts for a.json() query fields.
function parseJsonPayload<T>(data: unknown): T {
  const value = typeof data === 'string' ? (JSON.parse(data) as unknown) : data
  return value as T
}

test('parseJsonPayload accepts string or object snapshots', () => {
  const object = { sessionId: 's1', stateVersion: 3, phase: 'open' }
  const parsed = parseJsonPayload<typeof object>(JSON.stringify(object))
  assert.equal(parsed.sessionId, 's1')
  assert.equal(parseJsonPayload(object).stateVersion, 3)
})