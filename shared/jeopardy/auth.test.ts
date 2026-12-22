import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hostCannotJoinAsPlayer, isSessionHost } from './auth.ts'

test('host and co-host are staff controllers', () => {
  const identity = { sub: 'host-1', groups: ['bank-reviewers'] }
  assert.equal(isSessionHost(identity, 'host-1', ['co-1']), true)
  assert.equal(isSessionHost(identity, 'other', ['host-1']), true)
  assert.equal(isSessionHost({ sub: 'stu', groups: [] }, 'host', []), false)
})

test('session host and co-host cannot join as players', () => {
  const host = { sub: 'host-1', groups: ['bank-reviewers'] }
  assert.equal(hostCannotJoinAsPlayer(host, 'host-1', []), true)
  assert.equal(hostCannotJoinAsPlayer(host, 'other', ['host-1']), true)
  assert.equal(hostCannotJoinAsPlayer({ sub: 'stu' }, 'host', []), false)
})

test('non-host staff can join another session as a player', () => {
  assert.equal(
    hostCannotJoinAsPlayer(
      { sub: 'reviewer-2', groups: ['bank-reviewers'] },
      'host-1',
      [],
    ),
    false,
  )
})