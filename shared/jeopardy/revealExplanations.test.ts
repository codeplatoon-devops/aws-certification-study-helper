import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildPresentedRevealBundle,
  buildRevealExplanationBundle,
  parseInlineOptionSections,
} from './revealExplanations.ts'

test('parseInlineOptionSections finds lettered wrong-choice notes', () => {
  const text =
    'Overview. Why A is incorrect: Not IAM. Why C is wrong: It is a storage service.'
  const map = parseInlineOptionSections(text, 4)
  assert.equal(map.get(0), 'Not IAM.')
  assert.equal(map.get(2), 'It is a storage service.')
})

test('buildRevealExplanationBundle maps per-option explanations', () => {
  const bundle = buildRevealExplanationBundle(
    {
      options: ['O1', 'O2', 'O3', 'O4'],
      correctIndexes: [1],
      explanations: ['e0', 'e1 correct', 'e2 wrong', 'e3 wrong'],
    },
    ['O1', 'O2', 'O3', 'O4'],
    [1],
  )
  assert.equal(bundle.whyCorrect, 'e1 correct')
  assert.equal(bundle.optionBreakdown[0], 'e0')
  assert.equal(bundle.optionBreakdown[2], 'e2 wrong')
  assert.equal(bundle.optionBreakdown[3], 'e3 wrong')
})

test('buildPresentedRevealBundle follows shuffled options by text', () => {
  const bundle = buildPresentedRevealBundle(
    {
      options: ['Alpha', 'Beta', 'Gamma'],
      correctIndexes: [1],
      explanations: ['a wrong', 'b right', 'c wrong'],
    },
    ['Gamma', 'Beta', 'Alpha'],
    [1],
  )
  assert.equal(bundle.whyCorrect, 'b right')
  assert.equal(bundle.optionBreakdown[0], 'c wrong')
  assert.equal(bundle.optionBreakdown[2], 'a wrong')
  assert.equal(bundle.optionBreakdown[1], null)
})

test('buildPresentedRevealBundle maps per-option wrong notes by text only after shuffle', () => {
  const bundle = buildPresentedRevealBundle(
    {
      options: ['Alpha', 'Beta', 'Gamma', 'Delta'],
      correctIndexes: [0],
      explanations: ['ea', 'eb', 'note-for-gamma', 'ed'],
    },
    ['Delta', 'Gamma', 'Beta', 'Alpha'],
    [3],
  )
  assert.equal(bundle.optionBreakdown[3], null)
  assert.equal(bundle.optionBreakdown[1], 'note-for-gamma')
  assert.equal(bundle.optionBreakdown[0], 'ed')
  assert.equal(bundle.optionBreakdown[2], 'eb')
})

test('buildPresentedRevealBundle prefers structured whyCorrect and wrongOptionReasons', () => {
  const bundle = buildPresentedRevealBundle(
    {
      options: ['Alpha', 'Beta', 'Gamma'],
      correctIndexes: [1],
      explanations: [],
      whyCorrect: 'Beta is the right service for this workload.',
      wrongOptionReasons: {
        Alpha: 'Alpha is a storage service, not inference.',
        Gamma: 'Gamma does not provide this capability.',
      },
    },
    ['Gamma', 'Beta', 'Alpha'],
    [1],
  )
  assert.equal(bundle.whyCorrect, 'Beta is the right service for this workload.')
  assert.equal(bundle.optionBreakdown[0], 'Gamma does not provide this capability.')
  assert.equal(bundle.optionBreakdown[2], 'Alpha is a storage service, not inference.')
  assert.equal(bundle.optionBreakdown[1], null)
})

test('buildRevealExplanationBundle uses single blob for learning summary', () => {
  const bundle = buildRevealExplanationBundle(
    {
      options: ['A', 'B', 'C'],
      correctIndexes: [0],
      explanations: ['S3 is object storage; EC2 is compute.'],
    },
    ['A', 'B', 'C'],
    [0],
  )
  assert.equal(bundle.whyCorrect, 'S3 is object storage; EC2 is compute.')
  assert.equal(bundle.learningSummary, bundle.whyCorrect)
})