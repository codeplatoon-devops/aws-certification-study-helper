import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chatFirstName, givenNameForChat, looksLikeAccountId } from './chatName.ts'

const SUB = 'a1b2c3d4-e5f6-4178-9abc-def012345678'

test('looksLikeAccountId catches a Cognito sub and a long username', () => {
  assert.equal(looksLikeAccountId(SUB), true)
  assert.equal(looksLikeAccountId('codeplatoon_0123456789abcdef'), true)
  assert.equal(looksLikeAccountId('Steve'), false)
})

test('chatFirstName uses the first word of a preferred name', () => {
  assert.equal(
    chatFirstName({
      preferredName: 'Steve McKitrick',
      givenName: 'Stephen',
      email: 'other@example.com',
    }),
    'Steve',
  )
})

test('chatFirstName ignores a preferred name that is a user id', () => {
  assert.equal(
    chatFirstName({
      preferredName: SUB,
      givenName: 'Stephen',
      email: 'stephen.mckitrick@example.com',
    }),
    'Stephen',
  )
})

test('chatFirstName takes the first name from an email when no profile name exists', () => {
  assert.equal(
    chatFirstName({ email: 'stephen.mckitrick@example.com' }),
    'Stephen',
  )
})

test('chatFirstName uses the first word when the preferred name also has a number', () => {
  assert.equal(chatFirstName({ preferredName: 'Alex 2024' }), 'Alex')
})

test('chatFirstName skips a preferred name that is an email address', () => {
  assert.equal(
    chatFirstName({
      preferredName: 'steve@school.edu',
      givenName: 'Stephen',
    }),
    'Stephen',
  )
  assert.equal(chatFirstName({ preferredName: 'steve@school.edu' }), 'You')
  assert.equal(chatFirstName({ preferredName: 'steve@school.edu' }).includes('@'), false)
})

test('givenNameForChat keeps the school name ahead of the settings fallback', () => {
  assert.equal(givenNameForChat('Stephen', 'Steve'), 'Stephen')
  assert.equal(givenNameForChat('', 'Steve'), 'Steve')
  assert.equal(givenNameForChat('steve@school.edu', 'Steve'), 'Steve')
  assert.equal(givenNameForChat(SUB, 'Steve'), 'Steve')
  assert.equal(givenNameForChat(null, null), '')
})

test('chatFirstName uses a settings first name when school sign-in has none', () => {
  assert.equal(
    chatFirstName({
      givenName: givenNameForChat(null, 'Stephen James'),
      email: 'other@example.com',
    }),
    'Stephen',
  )
})

test('chatFirstName never falls back to a user id', () => {
  assert.equal(
    chatFirstName({
      preferredName: SUB,
      givenName: 'stu123456',
      email: 'a1b2c3d4-e5f6-4178-9abc-def012345678@example.com',
    }),
    'You',
  )
})
