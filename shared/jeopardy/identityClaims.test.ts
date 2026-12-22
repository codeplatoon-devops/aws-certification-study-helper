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
    { givenName: 'Kim', preferredName: undefined },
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