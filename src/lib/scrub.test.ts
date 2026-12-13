import assert from 'node:assert/strict'
import { test } from 'node:test'
import { scrubRoute } from './scrub.ts'

test('scrubRoute drops the Cognito authorization code and keeps the path', () => {
  assert.equal(
    scrubRoute('/?code=secret-auth-code&state=abc'),
    '/',
  )
  assert.equal(
    scrubRoute('/practice?mode=scenario&code=secret&scope=Cloud'),
    '/practice?mode=scenario&scope=Cloud',
  )
})

test('scrubRoute drops token hashes and keeps a plain fragment', () => {
  assert.equal(scrubRoute('/dashboard#access_token=eyJabc.def.ghi'), '/dashboard')
  assert.equal(scrubRoute('/practice#setup'), '/practice#setup')
})

test('scrubRoute still redacts a key pasted into the path', () => {
  const route = scrubRoute('/notes?q=sk-abcdefghijklmnopqrstuvwxyz')
  assert.equal(route.includes('sk-'), false)
  assert.match(route, /redacted/)
})
