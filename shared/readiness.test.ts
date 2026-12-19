import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  attemptSource,
  isOfficialBankAttempt,
  OFFICIAL_BANK_SOURCE,
  readinessSummary,
  scoredQuestionResults,
  weakDomains,
  type ReadinessAttempt,
  type ScoredDomainQuestion,
} from './readiness.ts'

function clfExam(
  day: number,
  score: number,
  extra: Partial<ReadinessAttempt> = {},
): ReadinessAttempt {
  return {
    completedAt: `2026-01-${String(day).padStart(2, '0')}T00:00:00.000Z`,
    questionCount: 65,
    scorePercent: score,
    scope: 'CLF-C02 full practice exam',
    payloadJson: JSON.stringify({ form: 'full', questions: [] }),
    ...extra,
  }
}

test('nine full exams do not produce an estimate', () => {
  const summary = readinessSummary(
    Array.from({ length: 9 }, (_, index) => clfExam(index + 1, 80)),
    'clf',
  )
  assert.equal(summary.examCount, 9)
  assert.equal(summary.estimate, null)
})

test('ten full exams average the latest ten raw percents', () => {
  const older = clfExam(1, 0)
  const latest = Array.from({ length: 10 }, (_, index) =>
    clfExam(index + 2, (index + 1) * 10),
  )
  const summary = readinessSummary([older, ...latest], 'clf')
  assert.equal(summary.examCount, 11)
  assert.equal(summary.estimate, 55)
})

test('AI practice exams do not count toward readiness', () => {
  const bank = clfExam(1, 90, {
    payloadJson: JSON.stringify({ form: 'full', retrieval: 'bank', questions: [] }),
  })
  const generated = clfExam(2, 10, {
    questionCount: 65,
    payloadJson: JSON.stringify({
      form: 'full',
      questionSource: 'generate',
      retrieval: 'semantic',
      questions: [],
    }),
  })
  const summary = readinessSummary([bank, generated], 'clf')
  assert.equal(isOfficialBankAttempt(bank), true)
  assert.equal(isOfficialBankAttempt(generated), false)
  assert.equal(attemptSource(bank.payloadJson), OFFICIAL_BANK_SOURCE)
  assert.equal(attemptSource(generated.payloadJson), 'generated')
  assert.equal(summary.examCount, 1)
})

test('form full and a 65-question sitting both count, drills do not', () => {
  const attempts: ReadinessAttempt[] = [
    clfExam(1, 10, {
      questionCount: 40,
      payloadJson: JSON.stringify({ form: 'full', questions: [] }),
    }),
    clfExam(2, 20, {
      questionCount: 65,
      payloadJson: JSON.stringify({ form: 'drill', questions: [] }),
    }),
    {
      completedAt: '2026-01-03T00:00:00.000Z',
      questionCount: 10,
      scorePercent: 100,
      scope: 'CLF-C02 Domain 1: Cloud Concepts (24% of scored content).',
      payloadJson: JSON.stringify({ form: 'drill', questions: [] }),
    },
    {
      completedAt: '2026-01-04T00:00:00.000Z',
      questionCount: 65,
      scorePercent: 100,
      scope: 'AIF-C01 full practice exam',
      payloadJson: JSON.stringify({ form: 'full', questions: [] }),
    },
  ]
  const summary = readinessSummary(attempts, 'clf')
  assert.equal(summary.examCount, 2)
  assert.equal(summary.estimate, null)
  assert.equal(readinessSummary(attempts, 'aif').examCount, 1)
})

test('weak domains are most missed first, and untagged questions stay out of domain averages', () => {
  const questions: ScoredDomainQuestion[] = [
    { domainNumber: 4, correct: true },
    { domainNumber: 4, correct: false },
    { domainNumber: 4, correct: false },
    { domainNumber: 4, correct: false },
    { domainNumber: 4, correct: false },
    { domainNumber: 3, correct: false },
    { domainNumber: 3, correct: false },
    { domainNumber: 3, correct: false },
    { domainNumber: 2, correct: false },
    { domainNumber: 1, correct: true },
    { domainNumber: 1, correct: false },
    ...Array.from({ length: 10 }, () => ({
      domainNumber: null,
      correct: true,
    })),
  ]
  const weak = weakDomains(questions, 'clf')
  assert.deepEqual(
    weak.map((domain) => domain.number),
    [4, 3, 2, 1],
  )
  assert.equal(weak[0].missed, 4)
  assert.equal(weak[0].total, 5)
  assert.equal(weak[0].accuracy, 20)
  assert.equal(weak[1].missed, 3)
  assert.equal(weak[1].total, 3)
  assert.equal(weak[2].total, 1)
  assert.equal(weak[3].total, 2)
  assert.equal(weak[3].accuracy, 50)
  assert.equal(
    weak.reduce((sum, domain) => sum + domain.total, 0),
    11,
  )

  const summary = readinessSummary(
    [
      {
        completedAt: '2026-02-01T00:00:00.000Z',
        questionCount: 65,
        scorePercent: 40,
        scope: 'CLF-C02 full practice exam',
        payloadJson: JSON.stringify({
          form: 'full',
          questions: questions.map((question, index) => ({
            id: `q${index}`,
            domainNumber: question.domainNumber,
            correct: question.correct,
          })),
        }),
      },
    ],
    'clf',
  )
  assert.equal(summary.estimate, null)
  assert.equal(summary.taggedQuestionCount, 11)
  assert.deepEqual(
    summary.weakDomains.map((domain) => domain.number),
    [4, 3, 2, 1],
  )
})

test('a domain at or above overall accuracy is omitted', () => {
  const weak = weakDomains(
    [
      { domainNumber: 1, correct: true },
      { domainNumber: 1, correct: true },
      { domainNumber: 4, correct: false },
      { domainNumber: null, correct: false },
    ],
    'clf',
  )
  assert.deepEqual(
    weak.map((domain) => domain.number),
    [4],
  )
})

test('saved answer keys score domain accuracy without a precomputed correct flag', () => {
  const summary = readinessSummary(
    [
      {
        completedAt: '2026-03-01T00:00:00.000Z',
        questionCount: 65,
        scorePercent: 50,
        scope: 'clf:chunked full practice exam',
        payloadJson: JSON.stringify({
          form: 'full',
          answers: {
            tagged: 'Amazon S3.',
            untagged: 'Wrong.',
          },
          questions: [
            {
              id: 'clf:chunked_ccp_questions_01.csv:1',
              type: 'multiple_choice',
              options: ['Amazon S3.', 'Amazon EBS.'],
              correctIndex: 0,
              domainNumber: 1,
            },
            {
              id: 'clf:chunked_ccp_questions_01.csv:2',
              type: 'multiple_choice',
              options: ['Amazon S3.', 'Amazon EBS.'],
              correctIndex: 0,
              domainNumber: null,
            },
          ],
        }),
      },
    ],
    'clf',
  )
  assert.equal(summary.taggedQuestionCount, 1)
  assert.equal(summary.weakDomains.length, 0)
})

test('a Lambda-shaped official payload extracts id and correctness without stems', () => {
  const payload = JSON.stringify({
    questions: [
      {
        id: 'clf:file:1',
        type: 'multiple_choice',
        stem: 'SECRET_STEM',
        options: ['Amazon S3', 'Amazon EC2'],
        correctIndexes: [0],
        correctIndex: 0,
        domainNumber: null,
      },
      {
        id: 'clf:file:2',
        type: 'multi_select',
        stem: 'OTHER_STEM',
        options: ['W', 'X', 'Y'],
        correctIndexes: [0, 1],
        domainNumber: null,
      },
    ],
    answers: {
      'clf:file:1': 'Amazon S3',
      'clf:file:2': JSON.stringify(['W', 'X']),
    },
    grades: [],
    gradingVersion: 2,
    mode: 'practice',
    questionSource: 'bank',
    retrieval: 'bank',
    form: 'drill',
  })
  const results = scoredQuestionResults(payload)
  assert.deepEqual(results, [
    { id: 'clf:file:1', correct: true },
    { id: 'clf:file:2', correct: true },
  ])
  const encoded = JSON.stringify(results)
  assert.equal(encoded.includes('SECRET_STEM'), false)
  assert.equal(encoded.includes('OTHER_STEM'), false)
  assert.equal(encoded.includes('Amazon S3'), false)
  assert.equal(encoded.includes('correctIndexes'), false)
})

test('scoredQuestionResults keeps ids and correctness without stems', () => {
  const payload = JSON.stringify({
    questionSource: 'bank',
    answers: { 'clf:a.csv:1': 'Amazon S3' },
    questions: [
      {
        id: 'clf:a.csv:1',
        stem: 'SECRET_STEM',
        options: ['Amazon S3', 'Amazon EC2'],
        correctIndex: 0,
        correct: true,
      },
    ],
  })
  assert.deepEqual(scoredQuestionResults(payload), [
    { id: 'clf:a.csv:1', correct: true },
  ])
  assert.equal(JSON.stringify(scoredQuestionResults(payload)).includes('SECRET_STEM'), false)
})
