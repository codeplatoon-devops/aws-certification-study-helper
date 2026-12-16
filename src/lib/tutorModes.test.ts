import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildTutorModeBlock,
  composerSeedForMode,
  isTutorModeId,
  joinModeAndCourseContext,
  shouldApplyComposerSeed,
  tutorModeById,
} from './tutorModes.ts'

test('tutorModeById falls back to Ask', () => {
  assert.equal(tutorModeById('nope').id, 'ask')
  assert.equal(isTutorModeId('quiz'), true)
  assert.equal(isTutorModeId('essay'), false)
})

test('quiz mode block requires multiple choice and withholds the key', () => {
  const block = buildTutorModeBlock('quiz', { scopeHint: 'IAM' })
  assert.match(block, /Quiz me/)
  assert.match(block, /A–D|A-D|four options/i)
  assert.match(block, /Do NOT reveal the answer yet/i)
  assert.match(block, /IAM/)
})

test('weak topics mode uses the student list when present', () => {
  const block = buildTutorModeBlock('weak_topics', {
    weakTopics: 'VPC, IAM',
  })
  assert.match(block, /VPC, IAM/)
  assert.equal(
    composerSeedForMode('weak_topics', { weakTopics: 'VPC' }),
    'Help me strengthen these weak topics: VPC',
  )
})

test('explain seed can include a navigation scope', () => {
  assert.equal(
    composerSeedForMode('explain', { scopeHint: 'Amazon VPC' }),
    'Explain this concept in plain language for an AWS cert student: Amazon VPC',
  )
})

test('compare mode keeps navigation scope in the block and seed', () => {
  const block = buildTutorModeBlock('compare', { scopeHint: 'SQS' })
  assert.match(block, /SQS/)
  assert.equal(
    composerSeedForMode('compare', { scopeHint: 'SQS' }),
    'Compare these two AWS services for the exam: SQS',
  )
})

test('weak topics without a list prefers practice misses over asking blank', () => {
  const block = buildTutorModeBlock('weak_topics', { weakTopics: '' })
  assert.match(block, /Prefer recent practice misses/)
  assert.doesNotMatch(block, /Ask which CLF\/AIF domain feels weakest, then teach that/)
})

test('joinModeAndCourseContext reserves room for the mode block', () => {
  const mode = 'MODE'.repeat(10)
  const course = 'C'.repeat(30_000)
  const joined = joinModeAndCourseContext(mode, course, 100)
  assert.equal(joined.length, 100)
  assert.ok(joined.startsWith(mode))
})

test('shouldApplyComposerSeed only fills an empty composer', () => {
  assert.equal(shouldApplyComposerSeed('', 'Quiz me on IAM'), true)
  assert.equal(shouldApplyComposerSeed('  already typed  ', 'Quiz me on IAM'), false)
  assert.equal(shouldApplyComposerSeed('', '   '), false)
})
