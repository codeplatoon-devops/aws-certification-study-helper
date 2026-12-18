import assert from 'node:assert/strict'
import { test } from 'node:test'
import { safeReturnPath, sameOriginSignInUrl } from './returnPath.ts'

test('safeReturnPath keeps an in-app path', () => {
  assert.equal(safeReturnPath('/practice'), '/practice')
  assert.equal(safeReturnPath('/history/abc'), '/history/abc')
})

const redirects = [
  'http://localhost:5173/',
  'https://dlevq3gifcrp9.cloudfront.net/',
]

test('sameOriginSignInUrl sends 127.0.0.1 to the localhost callback', () => {
  assert.equal(
    sameOriginSignInUrl('http://127.0.0.1:5173/practice?source=weakness', redirects),
    'http://localhost:5173/practice?source=weakness',
  )
})

test('sameOriginSignInUrl leaves an allowed origin alone', () => {
  assert.equal(sameOriginSignInUrl('http://localhost:5173/login', redirects), null)
  assert.equal(
    sameOriginSignInUrl('https://dlevq3gifcrp9.cloudfront.net/practice', redirects),
    null,
  )
})

test('safeReturnPath rejects an external or protocol-relative target', () => {
  assert.equal(safeReturnPath('https://example.com'), '/dashboard')
  assert.equal(safeReturnPath('//example.com'), '/dashboard')
  assert.equal(safeReturnPath('/\\example.com'), '/dashboard')
  assert.equal(safeReturnPath(null), '/dashboard')
})
