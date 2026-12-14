import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  allocateFullExam,
  attemptOwner,
  gradeStoredBankAnswer,
  isBankReviewer,
  presentBankItem,
  sampleItems,
  toStudentBankQuestion,
  type StoredBankItem,
} from './bankReview.ts'
import { signDrawToken, verifyDrawToken } from './drawToken.ts'

const item: StoredBankItem = {
  id: 'clf:file:1',
  cert: 'clf',
  stem: 'Choose TWO',
  options: ['A', 'B', 'C', 'D'],
  correctIndexes: [0, 1],
  multiSelect: true,
  explanations: ['Both A and B apply.'],
  tags: [],
  domainNumber: 2,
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
  assert.equal(shown.domainNumber, 2)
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

test('a full exam fills each domain before using untagged items', () => {
  const items = [
    { id: 'd1-a', domainNumber: 1 },
    { id: 'd1-b', domainNumber: 1 },
    { id: 'd2-a', domainNumber: 2 },
    { id: 'u1', domainNumber: null },
    { id: 'u2', domainNumber: null },
  ]
  const result = allocateFullExam(
    items,
    [
      { number: 1, count: 2 },
      { number: 2, count: 2 },
    ],
    () => 0,
  )
  assert.deepEqual(
    result.picked.map((row) => row.id).sort(),
    ['d1-a', 'd1-b', 'd2-a', 'u2'],
  )
  assert.equal(result.untagged, 1)
  assert.equal(result.picked.find((row) => row.id === 'u2')?.domainNumber, null)
  assert.deepEqual(result.counts, [
    { number: 1, count: 2 },
    { number: 2, count: 1 },
  ])
})

test('a short bank does not borrow another domain', () => {
  const result = allocateFullExam(
    [{ id: 'd1', domainNumber: 1 }],
    [
      { number: 1, count: 1 },
      { number: 2, count: 2 },
    ],
    () => 0,
  )
  assert.deepEqual(
    result.picked.map((row) => row.id),
    ['d1'],
  )
  assert.equal(result.counts.find((row) => row.number === 2)?.count, 0)
})

test('a draw token cannot carry more than 65 questions', () => {
  const secret = 'test-draw-secret'
  const now = 1_700_000_000_000
  const ids = Array.from({ length: 66 }, (_, index) => `q${index}`)
  const tooMany = signDrawToken({ owner: 'sub::student', ids, now, secret })
  const rejected = verifyDrawToken(tooMany, 'sub::student', now, secret)
  assert.equal(rejected.ok, false)
  if (!rejected.ok) assert.equal(rejected.reason, 'draw token has too many questions')
  const sixtyFive = signDrawToken({
    owner: 'sub::student',
    ids: ids.slice(0, 65),
    now,
    secret,
  })
  assert.equal(verifyDrawToken(sixtyFive, 'sub::student', now, secret).ok, true)
})

test('sample does not return more items than exist', () => {
  const picked = sampleItems([1, 2, 3], 10, () => 0)
  assert.equal(picked.length, 3)
})

test('a draw token grades only its own questions for that student', () => {
  const secret = 'test-draw-secret'
  const now = 1_700_000_000_000
  const token = signDrawToken({
    owner: 'sub::codeplatoonidc_testy',
    ids: ['aif:aip.csv:12', 'aif:aip.csv:53'],
    now,
    secret,
  })
  const ok = verifyDrawToken(token, 'sub::codeplatoonidc_testy', now + 1000, secret)
  assert.equal(ok.ok, true)
  if (ok.ok) assert.deepEqual(ok.ids, ['aif:aip.csv:12', 'aif:aip.csv:53'])
  assert.equal(
    verifyDrawToken(token, 'sub::codeplatoonidc_steve', now + 1000, secret).ok,
    false,
  )
  assert.equal(verifyDrawToken(token, 'sub::codeplatoonidc_testy', now + 5 * 60 * 60 * 1000, secret).ok, false)
  assert.equal(verifyDrawToken(`${token}x`, 'sub::codeplatoonidc_testy', now, secret).ok, false)
  assert.equal(attemptOwner({ sub: 'sub', username: 'codeplatoonidc_testy' }), 'sub::codeplatoonidc_testy')
})
