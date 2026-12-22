import assert from 'node:assert/strict'
import { test } from 'node:test'
import { identityStoreUsernameFromIdentity } from '../../../shared/jeopardy/identityClaims.ts'
import {
  IDENTITY_STORE_USER_NAME_ATTRIBUTE_PATH,
  identityStoreGetUserIdByUsernameInput,
  lookupDirectoryDisplayNameForIdentity,
} from './directoryLookup.ts'

test('GetUserId lookup uses Identity Store userName attribute path', () => {
  const input = identityStoreGetUserIdByUsernameInput('d-123', 'eden')
  assert.equal(IDENTITY_STORE_USER_NAME_ATTRIBUTE_PATH, 'userName')
  assert.equal(
    input.AlternateIdentifier?.UniqueAttribute?.AttributePath,
    'userName',
  )
  assert.equal(input.AlternateIdentifier?.UniqueAttribute?.AttributeValue, 'eden')
})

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