import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildTutorModeBlock,
  composerSeedForMode,
  isTutorModeId,
  joinModeAndCourseContext,
  shouldReplaceComposerDraft,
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

test('walk_miss mode tells the model to contrast choices and cite official sources', () => {
  const block = buildTutorModeBlock('walk_miss')
  assert.match(block, /Walk through a miss/)
  assert.match(block, /contrast their choice with the correct one/)
  assert.match(block, /one targeted practice drill/)
  assert.match(block, /Cite the source/)
  assert.match(block, /Do not invent/)
})

test('joinModeAndCourseContext reserves room for the mode block', () => {
  const mode = 'MODE'.repeat(10)
  const course = 'C'.repeat(30_000)
  const joined = joinModeAndCourseContext(mode, course, 100)
  assert.equal(joined.length, 100)
  assert.ok(joined.startsWith(mode))
})

test('shouldReplaceComposerDraft swaps a prior mode seed but keeps typed drafts', () => {
  const explain = 'Explain this concept in plain language for an AWS cert student: '
  const quiz = 'Quiz me with one multiple-choice question on: '
  assert.equal(shouldReplaceComposerDraft('', quiz, null), true)
  assert.equal(shouldReplaceComposerDraft(explain, quiz, explain), true)
  assert.equal(shouldReplaceComposerDraft(explain, '', explain), true)
  assert.equal(
    shouldReplaceComposerDraft('CloudTrail and my own notes', quiz, explain),
    false,
  )
  assert.equal(shouldReplaceComposerDraft(quiz, quiz, explain), true)
})
