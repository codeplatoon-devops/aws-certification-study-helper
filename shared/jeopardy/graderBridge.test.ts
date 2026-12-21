import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { StoredBankItem } from '../bankReview.ts'
import { openRoundSnapshot } from './keySnapshot.ts'
import {
  gradeJeopardySubmission,
  parseAnswerIndexes,
  studentAnswerPayload,
  validateSubmittedIndexes,
} from './graderBridge.ts'

const bankItem: StoredBankItem = {
  id: 'clf:1',
  cert: 'clf',
  stem: 'Pick TWO',
  options: ['Alpha', 'Beta', 'Gamma', 'Delta'],
  correctIndexes: [0, 2],
  multiSelect: true,
  explanations: ['Because.'],
  tags: [],
  domainNumber: 1,
  status: 'valid',
}

test('grader bridge maps shuffled single-select indexes to text', () => {
  const single = { ...bankItem, correctIndexes: [1], multiSelect: false }
  const { questionJson, keyJson } = openRoundSnapshot(single, () => 0.42)
  const correctIndex = keyJson.correctDisplayedIndexes[0]!
  const graded = gradeJeopardySubmission(
    questionJson,
    keyJson,
    'clf',
    single.id,
    [correctIndex],
  )
  assert.equal(graded.correct, true)
})

test('grader bridge grades multi-select via JSON text payload', () => {
  const { questionJson, keyJson } = openRoundSnapshot(bankItem, () => 0.25)
  const indexes = [...keyJson.correctDisplayedIndexes]
  validateSubmittedIndexes(indexes, questionJson.options.length, true)
  const payload = studentAnswerPayload(questionJson.options, indexes, true)
  assert.match(payload, /^\[/)
  const graded = gradeJeopardySubmission(
    questionJson,
    keyJson,
    'clf',
    bankItem.id,
    indexes,
  )
  assert.equal(graded.correct, true)
})

test('parseAnswerIndexes deduplicates and sorts', () => {
  assert.deepEqual(parseAnswerIndexes('[2,0,2,1]'), [0, 1, 2])
})

test('single-select rejects multiple indexes', () => {
  assert.throws(() => validateSubmittedIndexes([0, 1], 4, false))
})

test('question options align with key across random seeds', () => {
  const single = { ...bankItem, correctIndexes: [2], multiSelect: false }
  for (let seed = 0; seed < 40; seed += 1) {
    const random = () => {
      seed = (seed * 1664525 + 1013904223) % 2 ** 32
      return seed / 2 ** 32
    }
    const { questionJson, keyJson } = openRoundSnapshot(single, random)
    for (let i = 0; i < keyJson.correctDisplayedIndexes.length; i += 1) {
      const idx = keyJson.correctDisplayedIndexes[i]!
      assert.equal(questionJson.options[idx], keyJson.correctAnswerTexts[i])
    }
    const gradedCorrect = gradeJeopardySubmission(
      questionJson,
      keyJson,
      'clf',
      single.id,
      [...keyJson.correctDisplayedIndexes],
    )
    assert.equal(gradedCorrect.correct, true)
    const wrongIndex = questionJson.options.findIndex(
      (_, i) => !keyJson.correctDisplayedIndexes.includes(i),
    )
    if (wrongIndex >= 0) {
      const gradedWrong = gradeJeopardySubmission(
        questionJson,
        keyJson,
        'clf',
        single.id,
        [wrongIndex],
      )
      assert.equal(gradedWrong.correct, false)
    }
  }
})

test('multi-select partial answer always grades incorrect', () => {
  for (let seed = 0; seed < 20; seed += 1) {
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31
      return seed / 2 ** 31
    }
    const { questionJson, keyJson } = openRoundSnapshot(bankItem, random)
    for (let i = 0; i < keyJson.correctDisplayedIndexes.length; i += 1) {
      const idx = keyJson.correctDisplayedIndexes[i]!
      assert.equal(questionJson.options[idx], keyJson.correctAnswerTexts[i])
    }
    const onlyFirst = [keyJson.correctDisplayedIndexes[0]!]
    if (keyJson.correctDisplayedIndexes.length > 1) {
      const partial = gradeJeopardySubmission(
        questionJson,
        keyJson,
        'clf',
        bankItem.id,
        onlyFirst,
      )
      assert.equal(partial.correct, false)
    }
    const graded = gradeJeopardySubmission(
      questionJson,
      keyJson,
      'clf',
      bankItem.id,
      [...keyJson.correctDisplayedIndexes],
    )
    assert.equal(graded.correct, true)
  }
})