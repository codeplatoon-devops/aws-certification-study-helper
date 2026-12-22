import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lobbyDisplayNameForJoin } from './lobbyDisplayName.ts'

test('lobbyDisplayNameForJoin omits prefilled handle until the student edits', () => {
  assert.equal(
    lobbyDisplayNameForJoin({ value: 'Eden', userEdited: false }),
    undefined,
  )
})

test('lobbyDisplayNameForJoin sends an edited lobby name', () => {
  assert.equal(
    lobbyDisplayNameForJoin({ value: 'Eden McKenzie', userEdited: true }),
    'Eden McKenzie',
  )
})

test('lobbyDisplayNameForJoin treats blank edited value as omitted', () => {
  assert.equal(
    lobbyDisplayNameForJoin({ value: '   ', userEdited: true }),
    undefined,
  )
})

test('lobbyDisplayNameForJoin lets server resolve name after student clears the field', () => {
  assert.equal(
    lobbyDisplayNameForJoin({ value: '', userEdited: true }),
    undefined,
  )
})