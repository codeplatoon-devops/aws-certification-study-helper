import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  gradeStoredBankAnswer,
  isBankReviewer,
  presentBankItem,
  sampleItems,
  toStudentBankQuestion,
  type StoredBankItem,
} from './bankReview.ts'

const item: StoredBankItem = {
  id: 'clf:file:1',
  cert: 'clf',
  stem: 'Choose TWO',
  options: ['A', 'B', 'C', 'D'],
  correctIndexes: [0, 1],
  multiSelect: true,
  explanations: ['Both A and B apply.'],
  tags: [],
  status: 'valid',
}

test('students are not reviewers', () => {
  assert.equal(isBankReviewer({ groups: ['foxtrot-students'] }), false)
  assert.equal(isBankReviewer({ claims: { 'cognito:groups': 'bank-reviewers' } }), true)
  assert.equal(isBankReviewer(null), false)
})

test('shuffling keeps the same correct option texts', () => {
  let n = 0
  const seq = [0.9, 0.1, 0.6, 0.2]
  const shown = presentBankItem(item, () => seq[n++] ?? 0)
  const correct = shown.correctIndexes.map((index) => shown.options[index]).sort()
  assert.deepEqual(correct, ['A', 'B'])
  assert.equal(shown.options.length, 4)
  assert.notDeepEqual(shown.correctIndexes, [0, 1])
})

test('student draw omits the answer key and explanation', () => {
  const shown = toStudentBankQuestion(item, () => 0)
  assert.equal('correctIndexes' in shown, false)
  assert.equal('correctIndex' in shown, false)
  assert.equal('explanation' in shown, false)
  assert.equal(shown.type, 'multi_select')
  assert.equal(shown.options.length, 4)
})

test('bank grading uses option text after a shuffle', () => {
  let n = 0
  const shown = presentBankItem(item, () => [0.9, 0.1, 0.6, 0.2][n++] ?? 0)
  const picked = shown.correctIndexes.map((index) => shown.options[index])
  const graded = gradeStoredBankAnswer(item, JSON.stringify(picked))
  assert.equal(graded.correct, true)
  assert.deepEqual(graded.correctAnswers.sort(), ['A', 'B'])
  assert.equal(graded.explanation, 'Both A and B apply.')
  assert.equal(gradeStoredBankAnswer(item, JSON.stringify(['A'])).correct, false)
  assert.equal(gradeStoredBankAnswer(item, '').correct, false)
})

test('sample does not return more items than exist', () => {
  const picked = sampleItems([1, 2, 3], 10, () => 0)
  assert.equal(picked.length, 3)
})
