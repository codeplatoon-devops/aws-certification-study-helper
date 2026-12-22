import assert from 'node:assert/strict'
import { test } from 'node:test'
import { revealOutcomeForViewer } from './revealFeedback.ts'

test('revealOutcomeForViewer uses answer match not score delta', () => {
  assert.equal(
    revealOutcomeForViewer({
      viewerRole: 'player',
      mySubmissionStatus: 'submitted',
      myAnswer: [1],
      correctDisplayedIndexes: [0],
    }),
    'wrong',
  )
  assert.equal(
    revealOutcomeForViewer({
      viewerRole: 'player',
      mySubmissionStatus: 'submitted',
      myAnswer: [0],
      correctDisplayedIndexes: [0],
    }),
    'correct',
  )
})

test('revealOutcomeForViewer skips watchers and hosts', () => {
  assert.equal(
    revealOutcomeForViewer({
      viewerRole: 'spectator',
      mySubmissionStatus: 'waiting',
      myAnswer: [0],
      correctDisplayedIndexes: [0],
    }),
    null,
  )
  assert.equal(
    revealOutcomeForViewer({
      viewerRole: 'player',
      mySubmissionStatus: 'watching',
      myAnswer: null,
      correctDisplayedIndexes: [0],
    }),
    null,
  )
})