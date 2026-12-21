import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mainRoundPlayAllowed, tieChoicePending } from './sessionRules.ts'

test('tie choice pending blocks main rounds until resolved', () => {
  assert.equal(
    tieChoicePending({ status: 'active', tiebreakChoicePending: true }),
    true,
  )
  assert.equal(mainRoundPlayAllowed({ status: 'active', tiebreakChoicePending: true }), false)
  assert.equal(mainRoundPlayAllowed({ status: 'tiebreak', tiebreakChoicePending: false }), false)
  assert.equal(mainRoundPlayAllowed({ status: 'active', tiebreakChoicePending: false }), true)
})