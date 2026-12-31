import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  bankOrderWasLost,
  examQuestionNumber,
  examReviewHeading,
  missingSavedExamOrder,
  savedExamNumber,
  savedPermanentLabel,
} from './examReview.ts'

test('examReviewHeading uses the saved exam number and permanent label', () => {
  assert.equal(
    examReviewHeading({
      examNumber: 17,
      index: 3,
      total: 65,
      permanentLabel: 'CLF-0042',
    }),
    'Question 17 of 65 · CLF-0042',
  )
})

test('examQuestionNumber falls back to list order for older attempts', () => {
  assert.equal(examQuestionNumber({}, 16), 17)
  assert.equal(examQuestionNumber({ examNumber: 4 }, 16), 4)
})

test('saved examNumber and permanentLabel parse only when usable', () => {
  assert.equal(savedExamNumber(4), 4)
  assert.equal(savedExamNumber(0), undefined)
  assert.equal(savedPermanentLabel('CLF-0042'), 'CLF-0042')
  assert.equal(savedPermanentLabel('  '), undefined)
})

test('missingSavedExamOrder is true when any question lacks a usable number', () => {
  assert.equal(missingSavedExamOrder([]), false)
  assert.equal(missingSavedExamOrder([{}, {}]), true)
  assert.equal(missingSavedExamOrder([{ examNumber: 1 }, {}]), true)
  assert.equal(
    missingSavedExamOrder([{ examNumber: 1 }, { examNumber: 2 }]),
    false,
  )
})

test('bankOrderWasLost warns for older bank attempts only', () => {
  const old = [{ examNumber: null }]
  assert.equal(bankOrderWasLost({ questions: old, questionSource: 'bank' }), true)
  assert.equal(bankOrderWasLost({ questions: old, retrieval: 'bank' }), true)
  assert.equal(bankOrderWasLost({ questions: old, form: 'full' }), true)
  assert.equal(bankOrderWasLost({ questions: old, questionSource: 'generate' }), false)
  assert.equal(bankOrderWasLost({ questions: old, retrieval: 'semantic' }), false)
  assert.equal(
    bankOrderWasLost({ questions: [{ examNumber: 1 }], questionSource: 'bank' }),
    false,
  )
})
