import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  bankDrawStudentError,
  currencyDrawNote,
  launchFromSearch,
} from './practiceLaunch.ts'

test('currency note is silent when validation is off', () => {
  assert.equal(currencyDrawNote({ currencyValidate: false, checked: 3 }), null)
  assert.equal(currencyDrawNote({ currencyValidate: true }), null)
})

test('currency note names unchecked questions in a cold draw', () => {
  assert.equal(
    currencyDrawNote({ currencyValidate: true, checked: 10, cached: 0, unchecked: 55 }),
    '10 questions re-checked against current AWS docs; 55 questions still instructor-validated but not yet re-checked against current docs.',
  )
  assert.equal(
    currencyDrawNote({ currencyValidate: true, checked: 0, cached: 1, unchecked: 0 }),
    '1 question already current.',
  )
})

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

test('an empty verified bank tells the student to ask a TA', () => {
  assert.equal(
    bankDrawStudentError({ form: 'drill', available: 0, complete: false, drawn: 0 }),
    'Not enough validated questions yet — ask a TA.',
  )
})

test('a short full-exam draw tells the student to try a drill', () => {
  const message =
    'This full exam could not be filled with currency-checked questions. Try a shorter drill or ask a TA.'
  assert.equal(
    bankDrawStudentError({ form: 'full', available: 12, complete: false, drawn: 12 }),
    message,
  )
  assert.equal(
    bankDrawStudentError({ form: 'full', available: 0, complete: false, drawn: 0 }),
    message,
  )
  assert.equal(
    bankDrawStudentError({
      form: 'full',
      available: 12,
      complete: false,
      drawn: 12,
      currencyValidate: false,
    }),
    'This full exam could not be filled from the verified bank. Try a shorter drill or ask a TA.',
  )
})

test('a complete bank draw has no student error', () => {
  assert.equal(
    bankDrawStudentError({ form: 'drill', available: 40, complete: true, drawn: 5 }),
    null,
  )
  assert.equal(
    bankDrawStudentError({ form: 'full', available: 200, complete: true, drawn: 65 }),
    null,
  )
})

test('a filled draw is not blocked when the pool size was omitted', () => {
  assert.equal(
    bankDrawStudentError({ form: 'drill', complete: true, drawn: 5 }),
    null,
  )
  assert.equal(
    bankDrawStudentError({ form: 'full', complete: true, drawn: 65 }),
    null,
  )
})
