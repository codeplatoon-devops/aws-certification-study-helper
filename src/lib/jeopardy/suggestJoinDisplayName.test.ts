import assert from 'node:assert/strict'
import { test } from 'node:test'
import { suggestJeopardyJoinDisplayName } from './suggestJoinDisplayName.ts'

test('suggestJeopardyJoinDisplayName prefers Settings preferredName', () => {
  assert.equal(
    suggestJeopardyJoinDisplayName({
      userId: 'sub',
      username: 'codeplatoonidc_eden',
      profilePreferredName: 'Eden K.',
    }),
    'Eden K.',
  )
})

test('suggestJeopardyJoinDisplayName handles CodePlatoonIDC usernames', () => {
  assert.equal(
    suggestJeopardyJoinDisplayName({
      userId: 'sub',
      username: 'codeplatoonidc_eden',
      email: 'ekmckenzie26@gmail.com',
    }),
    'Eden',
  )
})