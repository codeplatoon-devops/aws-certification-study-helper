import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  bankAttemptId,
  currencyCheckBatchSize,
  currencyCheckHasReserve,
  currencyCheckWindow,
  currencyDrawPlan,
  CURRENCY_CHECK_RESERVE_MS,
  DRAW_HARD_STOP_MS,
  FULL_EXAM_VALIDATE_CAP,
  reportItemAllowed,
  studentDrawPayload,
  studentReporterHash,
} from './bankDrawGate.ts'

test('a validated full exam can check enough items to fill 65', () => {
  const plan = currencyDrawPlan({
    form: 'full',
    currencyValidate: true,
    need: 65,
  })
  assert.equal(plan.allowUnchecked, false)
  assert.equal(plan.maxValidate, FULL_EXAM_VALIDATE_CAP)
  assert.ok(plan.maxValidate >= 65)
  assert.equal(plan.deadlineMs, 20_000)
})

test('drills keep an unchecked top-up budget', () => {
  const plan = currencyDrawPlan({
    form: 'drill',
    currencyValidate: true,
    need: 5,
  })
  assert.equal(plan.allowUnchecked, true)
  assert.equal(plan.maxValidate, 5)
})

test('currency fill keeps checking after rejects until the exam is full', () => {
  assert.equal(
    currencyCheckBatchSize({
      need: 65,
      picked: 50,
      checked: 10,
      maxValidate: 80,
      staleRemaining: 40,
      deadlinePassed: false,
    }),
    15,
  )
  assert.equal(
    currencyCheckBatchSize({
      need: 65,
      picked: 65,
      checked: 20,
      maxValidate: 80,
      staleRemaining: 10,
      deadlinePassed: false,
    }),
    0,
  )
})

test('a deadline with less than one currency call remaining starts no new batch', () => {
  assert.equal(currencyCheckHasReserve(1_000, 1_000 + CURRENCY_CHECK_RESERVE_MS), true)
  assert.equal(currencyCheckHasReserve(1_000, 1_000 + CURRENCY_CHECK_RESERVE_MS - 1), false)
  assert.equal(
    currencyCheckBatchSize({
      need: 65,
      picked: 50,
      checked: 10,
      maxValidate: 80,
      staleRemaining: 40,
      deadlinePassed: false,
      remainingMs: CURRENCY_CHECK_RESERVE_MS - 1,
    }),
    0,
  )
  assert.equal(
    currencyCheckBatchSize({
      need: 65,
      picked: 50,
      checked: 10,
      maxValidate: 80,
      staleRemaining: 40,
      deadlinePassed: false,
      remainingMs: CURRENCY_CHECK_RESERVE_MS,
    }),
    15,
  )
})

test('the reserve is measured against the request ceiling, not the check window', () => {
  const drill = currencyCheckWindow({ startedAt: 0, now: 0, deadlineMs: 12_000 })
  assert.equal(drill.deadline, 12_000)
  assert.equal(drill.stopAt, DRAW_HARD_STOP_MS)
  assert.equal(currencyCheckHasReserve(10_000, drill.stopAt), true)

  const full = currencyCheckWindow({ startedAt: 0, now: 0, deadlineMs: 20_000 })
  assert.equal(full.deadline, 20_000)

  // Time spent reading the bank comes out of the same request ceiling.
  const slowRead = currencyCheckWindow({
    startedAt: 0,
    now: 5_000,
    deadlineMs: 20_000,
  })
  assert.equal(slowRead.deadline, DRAW_HARD_STOP_MS - CURRENCY_CHECK_RESERVE_MS)

  const lateLambda = currencyCheckWindow({
    startedAt: 0,
    now: 0,
    deadlineMs: 20_000,
    lambdaRemainingMs: 15_000,
  })
  assert.ok(lateLambda.stopAt <= 15_000)
  assert.equal(lateLambda.deadline, lateLambda.stopAt - CURRENCY_CHECK_RESERVE_MS)
})

test('a short full exam returns no questions', () => {
  const short = studentDrawPayload({
    form: 'full',
    questions: Array.from({ length: 12 }, (_, i) => `q${i}`),
  })
  assert.deepEqual(short, { questions: [], complete: false })
  const drill = studentDrawPayload({ form: 'drill', questions: ['a', 'b'] })
  assert.equal(drill.complete, true)
  assert.equal(drill.questions.length, 2)
})

test('a report is accepted only for an item on that draw', () => {
  assert.equal(reportItemAllowed(['clf:a', 'clf:b'], 'clf:b'), true)
  assert.equal(reportItemAllowed(['clf:a'], 'clf:z'), false)
})

test('grade retries reuse the same attempt id', () => {
  assert.equal(
    bankAttemptId('sub::a', 'token-1'),
    bankAttemptId('sub::a', 'token-1'),
  )
  assert.notEqual(
    bankAttemptId('sub::a', 'token-1'),
    bankAttemptId('sub::a', 'token-2'),
  )
})

test('reporter hashes do not store the raw owner', () => {
  const hash = studentReporterHash('sub::student', 'clf:file:1')
  assert.equal(hash.includes('sub::student'), false)
  assert.equal(hash, studentReporterHash('sub::student', 'clf:file:1'))
})
