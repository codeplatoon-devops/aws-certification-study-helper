import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { idFromHash, scrollToLocationHash } from './hashScroll.ts'

test('idFromHash reads the official exam breakdown fragment', () => {
  assert.equal(idFromHash('#official-exam-breakdown'), 'official-exam-breakdown')
  assert.equal(idFromHash('official-exam-breakdown'), 'official-exam-breakdown')
  assert.equal(idFromHash(''), null)
  assert.equal(idFromHash('#'), null)
})

test('scrollToLocationHash waits until the target is in the DOM', () => {
  const queued: Array<() => void> = []
  let present = false
  let scrolled = 0
  const stop = scrollToLocationHash('#official-exam-breakdown', {
    getElementById: (id) => {
      if (!present || id !== 'official-exam-breakdown') return null
      return {
        scrollIntoView: () => {
          scrolled += 1
        },
      }
    },
    schedule: (callback) => {
      queued.push(callback)
      return queued.length
    },
    cancel: () => {},
    maxAttempts: 5,
  })

  assert.equal(scrolled, 0)
  present = true
  queued.shift()?.()
  assert.equal(scrolled, 1)
  stop()
})

test('scrollToLocationHash ignores an empty hash', () => {
  let lookups = 0
  scrollToLocationHash('', {
    getElementById: () => {
      lookups += 1
      return null
    },
  })
  assert.equal(lookups, 0)
})

test('Practice scrolls to the official exam breakdown hash after mount', () => {
  const practice = readFileSync(
    new URL('../pages/PracticeTestPage.tsx', import.meta.url),
    'utf8',
  )
  assert.match(practice, /scrollToLocationHash\(location\.hash/)
  assert.match(practice, /<ExamBreakdown track=\{track\} \/>/)
  assert.match(
    practice,
    /useEffect\(\(\) => \{\s*let stop = scrollToLocationHash\(location\.hash[\s\S]*?\}, \[location\.hash\]\)/,
  )
  assert.doesNotMatch(
    practice,
    /scrollToLocationHash\(location\.hash[\s\S]*?\}, \[location\.hash, phase\]\)/,
  )
})
