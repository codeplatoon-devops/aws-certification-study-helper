import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  isSessionHost,
  staffCannotJoinAsPlayer,
} from './auth.ts'

test('host and co-host are staff controllers', () => {
  const identity = { sub: 'host-1', groups: ['bank-reviewers'] }
  assert.equal(isSessionHost(identity, 'host-1', ['co-1']), true)
  assert.equal(isSessionHost(identity, 'other', ['host-1']), true)
  assert.equal(isSessionHost({ sub: 'stu', groups: [] }, 'host', []), false)
})

test('staff controlling a session cannot join as a player', () => {
  const identity = { sub: 'host-1', groups: ['bank-reviewers'] }
  assert.equal(staffCannotJoinAsPlayer(identity, 'host-1', []), true)
  assert.equal(staffCannotJoinAsPlayer({ sub: 'stu' }, 'host', []), false)
})

test('any bank-reviewer cannot join a session as a player', () => {
  assert.equal(
    staffCannotJoinAsPlayer(
      { sub: 'reviewer-2', groups: ['bank-reviewers'] },
      'host-1',
      [],
    ),
    true,
  )
})
