import assert from 'node:assert/strict'
import { test } from 'node:test'
import { safeReturnPath } from './returnPath.ts'

test('safeReturnPath keeps an in-app path', () => {
  assert.equal(safeReturnPath('/practice'), '/practice')
  assert.equal(safeReturnPath('/history/abc'), '/history/abc')
})

test('safeReturnPath rejects an external or protocol-relative target', () => {
  assert.equal(safeReturnPath('https://example.com'), '/dashboard')
  assert.equal(safeReturnPath('//example.com'), '/dashboard')
  assert.equal(safeReturnPath('/\\example.com'), '/dashboard')
  assert.equal(safeReturnPath(null), '/dashboard')
})
