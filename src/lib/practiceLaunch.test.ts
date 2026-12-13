import assert from 'node:assert/strict'
import { test } from 'node:test'
import { launchFromSearch } from './practiceLaunch.ts'

test('scenario links open multiple-choice generate mode', () => {
  const launch = launchFromSearch(
    new URLSearchParams('mode=scenario&scope=Cloud+Concepts'),
  )
  assert.equal(launch.questionSource, 'generate')
  assert.equal(launch.practiceMode, null)
})

test('a normal practice link keeps the bank default', () => {
  const launch = launchFromSearch(new URLSearchParams('scope=Security&count=5'))
  assert.equal(launch.questionSource, null)
  assert.equal(launch.practiceMode, null)
})
