import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import {
  clearReturnPath,
  clearSkipRememberingReturnPath,
  peekReturnPath,
  rememberReturnPath,
  safeReturnPath,
  sameOriginSignInUrl,
  shouldSkipRememberingReturnPath,
  skipRememberingCurrentPath,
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

test('peekReturnPath can be read twice without consuming the stored path', () => {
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
    assert.equal(
      peekReturnPath('/dashboard'),
      '/practice#official-exam-breakdown',
    )
    assert.equal(
      peekReturnPath('/dashboard'),
      '/practice#official-exam-breakdown',
    )
    clearReturnPath()
    assert.equal(peekReturnPath('/dashboard'), '/dashboard')
  } finally {
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: original,
    })
  }
})

test('sign-in return reads the stored path without deleting it during render', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8')
  const login = readFileSync(new URL('../pages/LoginPage.tsx', import.meta.url), 'utf8')
  const auth = readFileSync(new URL('../auth/RequireAuth.tsx', import.meta.url), 'utf8')
  assert.match(app, /peekReturnPath\('\/dashboard'\)/)
  assert.doesNotMatch(app, /takeReturnPath\(/)
  assert.match(login, /peekReturnPath\(fromState\)/)
  assert.doesNotMatch(login, /takeReturnPath\(/)
  assert.match(auth, /clearReturnPath\(/)
})

test('sign-out skips remembering the page the student just left', () => {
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
    skipRememberingCurrentPath('/practice#official-exam-breakdown')
    clearReturnPath()
    assert.equal(
      shouldSkipRememberingReturnPath('/practice#official-exam-breakdown'),
      true,
    )
    assert.equal(shouldSkipRememberingReturnPath('/tutor'), false)
    assert.equal(peekReturnPath('/dashboard'), '/dashboard')
    clearSkipRememberingReturnPath()
    assert.equal(
      shouldSkipRememberingReturnPath('/practice#official-exam-breakdown'),
      false,
    )
  } finally {
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      value: original,
    })
  }
})

test('sign-out clears the return path and RequireAuth does not restash it', () => {
  const authProvider = readFileSync(
    new URL('../auth/AuthProvider.tsx', import.meta.url),
    'utf8',
  )
  const auth = readFileSync(new URL('../auth/RequireAuth.tsx', import.meta.url), 'utf8')
  const login = readFileSync(new URL('../pages/LoginPage.tsx', import.meta.url), 'utf8')
  assert.match(authProvider, /clearReturnPath\(/)
  assert.match(authProvider, /skipRememberingCurrentPath\(/)
  assert.match(auth, /shouldSkipRememberingReturnPath\(/)
  assert.match(login, /clearSkipRememberingReturnPath\(/)
})
