import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  jeopardyJoinDisplayName,
  jeopardyNameFromClaims,
  normalizeBankIdentity,
} from './identityClaims.ts'

test('jeopardyNameFromClaims prefers Identity Center given_name', () => {
  assert.deepEqual(
    jeopardyNameFromClaims({ given_name: 'Kim', email: 'kim@school.edu' }),
    { givenName: 'Kim', preferredName: 'kim' },
  )
})

test('jeopardyNameFromClaims uses SAML name when given_name is absent', () => {
  assert.deepEqual(jeopardyNameFromClaims({ name: 'Troy A. Instructor' }), {
    givenName: 'Troy',
    preferredName: undefined,
  })
})

test('jeopardyNameFromClaims uses email local-part as a last resort', () => {
  assert.deepEqual(
    jeopardyNameFromClaims({ email: 'jordan.smith@students.codeplatoon.org' }),
    { givenName: undefined, preferredName: 'jordan.smith' },
  )
})

test('normalizeBankIdentity merges top-level Cognito fields into claims', () => {
  const identity = normalizeBankIdentity({
    sub: 'student-sub',
    given_name: 'Alex',
    email: 'alex@school.edu',
    claims: { sub: 'student-sub' },
  })
  assert.equal(identity?.claims?.given_name, 'Alex')
  assert.equal(identity?.claims?.email, 'alex@school.edu')
})

test('jeopardyJoinDisplayName uses merged claims at join time', () => {
  const name = jeopardyJoinDisplayName(
    {
      sub: 'abc',
      name: 'Jordan Lee',
      claims: {},
    },
    3,
  )
  assert.equal(name, 'Jordan')
})

test('CodePlatoonIDC SAML users without given_name use cognito:username handle', () => {
  const name = jeopardyJoinDisplayName(
    {
      sub: 'federated-sub',
      username: 'codeplatoonidc_eden',
      claims: {
        email: 'ekmckenzie26@gmail.com',
        'cognito:username': 'codeplatoonidc_eden',
        identities:
          '[{"userId":"eden","providerName":"CodePlatoonIDC","providerType":"SAML"}]',
      },
    },
    1,
  )
  assert.equal(name, 'Eden')
})

test('StudentProfile preferredName wins over Cognito and SAML handles', () => {
  const name = jeopardyJoinDisplayName(
    {
      sub: 'x',
      username: 'codeplatoonidc_eden',
      claims: { given_name: 'Eden', 'cognito:username': 'codeplatoonidc_eden' },
    },
    1,
    undefined,
    'Ekm',
  )
  assert.equal(name, 'Ekm')
})

test('jeopardyJoinDisplayName honors a student-confirmed lobby name', () => {
  const name = jeopardyJoinDisplayName(
    { sub: 'x', username: 'codeplatoonidc_eden', claims: {} },
    1,
    'Eden M.',
  )
  assert.equal(name, 'Eden M.')
})

test('IAM Identity Center directory name beats SAML handle and Cognito claims', () => {
  const name = jeopardyJoinDisplayName(
    {
      sub: 'x',
      username: 'codeplatoonidc_eden',
      claims: {
        given_name: 'Eden',
        'cognito:username': 'codeplatoonidc_eden',
      },
    },
    1,
    undefined,
    undefined,
    'Eden McKenzie',
  )
  assert.equal(name, 'Eden McKenzie')
})

test('lobby displayName overrides IAM Identity Center directory name', () => {
  const name = jeopardyJoinDisplayName(
    { sub: 'x', username: 'codeplatoonidc_eden', claims: {} },
    1,
    'Captain Eden',
    undefined,
    'Eden McKenzie',
  )
  assert.equal(name, 'Captain Eden')
})

test('directory lookup skips email-like directory values', () => {
  const name = jeopardyJoinDisplayName(
    { sub: 'x', username: 'codeplatoonidc_eden', claims: {} },
    1,
    undefined,
    undefined,
    'eden@school.edu',
  )
  assert.equal(name, 'Eden')
})