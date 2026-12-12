import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyColorScheme, readColorScheme, storeColorScheme } from './theme.ts'

type ClassList = {
  toggle(name: string, on: boolean): void
  contains(name: string): boolean
}

function classList(): ClassList {
  const names = new Set<string>()
  return {
    toggle(name, on) {
      if (on) names.add(name)
      else names.delete(name)
    },
    contains(name) {
      return names.has(name)
    },
  }
}

function installDom(options: {
  stored?: string | null
  prefersDark?: boolean
  blockStorage?: boolean
}) {
  const store = new Map<string, string>()
  if (options.stored) store.set('aws-cert-color-scheme', options.stored)
  const html = classList()
  const body = classList()
  const previous = {
    document: globalThis.document,
    window: globalThis.window,
    localStorage: globalThis.localStorage,
  }
  Object.assign(globalThis, {
    document: { documentElement: { classList: html }, body: { classList: body } },
    localStorage: {
      getItem(key: string) {
        if (options.blockStorage) throw new Error('blocked')
        return store.get(key) ?? null
      },
      setItem(key: string, value: string) {
        if (options.blockStorage) throw new Error('blocked')
        store.set(key, value)
      },
    },
    window: {
      matchMedia() {
        return { matches: Boolean(options.prefersDark) }
      },
    },
  })
  return {
    html,
    body,
    store,
    restore() {
      globalThis.document = previous.document
      globalThis.window = previous.window
      globalThis.localStorage = previous.localStorage
    },
  }
}

test('readColorScheme prefers a stored choice over the system theme', () => {
  const dom = installDom({ stored: 'light', prefersDark: true })
  try {
    assert.equal(readColorScheme(), 'light')
  } finally {
    dom.restore()
  }
})

test('readColorScheme follows the system theme when nothing is stored', () => {
  const dom = installDom({ prefersDark: true })
  try {
    assert.equal(readColorScheme(), 'dark')
  } finally {
    dom.restore()
  }
})

test('readColorScheme falls back to light when storage is blocked', () => {
  const dom = installDom({ blockStorage: true, prefersDark: false })
  try {
    assert.equal(readColorScheme(), 'light')
  } finally {
    dom.restore()
  }
})

test('applyColorScheme toggles shadcn and Syncfusion classes together', () => {
  const dom = installDom({})
  try {
    applyColorScheme('dark')
    assert.equal(dom.html.contains('dark'), true)
    assert.equal(dom.html.contains('e-dark-mode'), true)
    assert.equal(dom.body.contains('dark'), true)
    assert.equal(dom.body.contains('e-dark-mode'), true)
    applyColorScheme('light')
    assert.equal(dom.html.contains('dark'), false)
    assert.equal(dom.html.contains('e-dark-mode'), false)
    assert.equal(dom.body.contains('e-dark-mode'), false)
  } finally {
    dom.restore()
  }
})

test('storeColorScheme still applies the theme when storage is blocked', () => {
  const dom = installDom({ blockStorage: true })
  try {
    storeColorScheme('dark')
    assert.equal(dom.html.contains('dark'), true)
    assert.equal(dom.store.has('aws-cert-color-scheme'), false)
  } finally {
    dom.restore()
  }
})
