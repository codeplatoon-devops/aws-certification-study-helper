import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readJeopardyMuted, writeJeopardyMuted } from './mute.ts'

test('mute defaults to true when storage missing', () => {
  if (typeof globalThis.localStorage === 'undefined') return
  const key = 'jeopardy-muted'
  const previous = globalThis.localStorage.getItem(key)
  try {
    globalThis.localStorage.removeItem(key)
    assert.equal(readJeopardyMuted(), true)
    writeJeopardyMuted(false)
    assert.equal(readJeopardyMuted(), false)
  } finally {
    if (previous === null) globalThis.localStorage.removeItem(key)
    else globalThis.localStorage.setItem(key, previous)
  }
})