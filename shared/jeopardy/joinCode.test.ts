import assert from 'node:assert/strict'
import { test } from 'node:test'
import { generateJoinCode, normalizeJoinCode } from './joinCode.ts'

test('join codes are six unambiguous characters', () => {
  let n = 0
  const code = generateJoinCode(() => n++ % 30)
  assert.equal(code.length, 6)
  assert.match(code, /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]+$/)
})

test('normalizeJoinCode trims and uppercases', () => {
  assert.equal(normalizeJoinCode(' ab3cdk '), 'AB3CDK')
})