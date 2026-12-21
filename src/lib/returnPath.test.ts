import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  rememberReturnPath,
  safeReturnPath,
  sameOriginSignInUrl,
  takeReturnPath,
} from './returnPath.ts'

test('safeReturnPath keeps an in-app path', () => {
  assert.equal(safeReturnPath('/practice'), '/practice')
  assert.equal(safeReturnPath('/history/abc'), '/history/abc')
  assert.equal(
    safeReturnPath('/practice#official-exam-breakdown'),
    '/practice#official-exam-breakdown',
  )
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

test('takeReturnPath restores a stored hash link once', () => {
  const store = new Map<string, string>()
  const original = globalThis.sessionStorage
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
    },
  })
  try {
    rememberReturnPath('/practice#official-exam-breakdown')
    assert.equal(takeReturnPath('/dashboard'), '/practice#official-exam-breakdown')
    assert.equal(takeReturnPath('/dashboard'), '/dashboard')
  } finally {
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: original,
    })
  }
})
