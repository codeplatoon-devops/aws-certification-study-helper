import assert from 'node:assert/strict'
import { test } from 'node:test'
import { identityStoreUsernameFromIdentity } from '../../../shared/jeopardy/identityClaims.ts'
import { lookupDirectoryDisplayNameForIdentity } from './directoryLookup.ts'

test('identityStoreUsernameFromIdentity normalizes CodePlatoonIDC usernames', () => {
  assert.equal(
    identityStoreUsernameFromIdentity({
      sub: 'x',
      username: 'codeplatoonidc_eden',
      claims: { 'cognito:username': 'codeplatoonidc_eden' },
    }),
    'eden',
  )
})

test('lookupDirectoryDisplayNameForIdentity returns null when IDENTITY_STORE_ID is unset', async () => {
  const previous = process.env.IDENTITY_STORE_ID
  delete process.env.IDENTITY_STORE_ID
  try {
    assert.equal(
      await lookupDirectoryDisplayNameForIdentity({
        sub: 'x',
        username: 'codeplatoonidc_eden',
        claims: { 'cognito:username': 'codeplatoonidc_eden' },
      }),
      null,
    )
  } finally {
    if (previous != null) process.env.IDENTITY_STORE_ID = previous
    else delete process.env.IDENTITY_STORE_ID
  }
})