import assert from 'node:assert/strict'
import { test } from 'node:test'
import { directoryDisplayNameFromUser } from './identityStoreDisplayName.ts'

test('directoryDisplayNameFromUser prefers DisplayName', () => {
  assert.equal(
    directoryDisplayNameFromUser({
      DisplayName: 'Eden McKenzie',
      Name: { GivenName: 'Eden', FamilyName: 'McKenzie' },
    }),
    'Eden McKenzie',
  )
})

test('directoryDisplayNameFromUser uses GivenName and FamilyName when DisplayName is absent', () => {
  assert.equal(
    directoryDisplayNameFromUser({
      Name: { GivenName: 'Ada', FamilyName: 'Lovelace' },
    }),
    'Ada Lovelace',
  )
})

test('directoryDisplayNameFromUser skips email-like DisplayName', () => {
  assert.equal(
    directoryDisplayNameFromUser({
      DisplayName: 'eden@school.edu',
      Name: { GivenName: 'Eden', FamilyName: 'M.' },
    }),
    'Eden M.',
  )
})

test('directoryDisplayNameFromUser returns empty when nothing usable', () => {
  assert.equal(directoryDisplayNameFromUser({ DisplayName: 'x@y.com' }), '')
})