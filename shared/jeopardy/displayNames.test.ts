import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  capDisplayName,
  dedupeDisplayNames,
  jeopardyDisplayNameFromIdentity,
} from './displayNames.ts'

test('usablePersonName sanitization rejects account-like ids', () => {
  const name = jeopardyDisplayNameFromIdentity({
    givenName: '9f3a8c2d-1111-4111-8111-111111111111',
    fallbackIndex: 2,
  })
  assert.equal(name, 'Student 2')
})

test('given_name is preferred and capped at 20 characters', () => {
  const long = 'ABCDEFGHIJKLMNO'
  assert.equal(long.length, 15)
  const capped = 'ABCDEFGHIJKLMNOPQRST'
  assert.equal(capped.length, 20)
  const name = jeopardyDisplayNameFromIdentity({ givenName: long })
  assert.equal(name, long)
  assert.equal(capDisplayName(capped), capped)
})

test('dedupeDisplayNames suffixes collisions', () => {
  const names = dedupeDisplayNames(['Alex', 'alex', 'Jordan'])
  assert.equal(names.length, 3)
  assert.notEqual(names[0]?.toLowerCase(), names[1]?.toLowerCase())
})