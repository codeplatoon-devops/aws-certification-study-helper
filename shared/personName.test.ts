import assert from 'node:assert/strict'
import { test } from 'node:test'
import { friendlyHandleFromToken } from './personName.ts'

test('friendlyHandleFromToken capitalizes Identity Center handles', () => {
  assert.equal(friendlyHandleFromToken('eden'), 'Eden')
  assert.equal(friendlyHandleFromToken('ekmckenzie26'), 'Ekmckenzie26')
})

test('friendlyHandleFromToken uses the first segment of dotted handles', () => {
  assert.equal(friendlyHandleFromToken('jordan.smith'), 'Jordan')
})