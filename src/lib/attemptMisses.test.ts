import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Attempt } from './attempts.ts'
import {
  collectRecentMisses,
  formatMissesForPersonalization,
  officialSourceUrlFromQuestion,
} from './attemptMisses.ts'

function attemptWithPayload(payload: unknown, score = 40): Attempt {
  return {
    id: 'att-1',
    scope: 'CLF Domain 1',
    scorePercent: score,
    questionCount: 2,
    topicsJson: '["CLF-C02"]',
    completedAt: '2026-12-01T15:00:00.000Z',
    payloadJson: JSON.stringify(payload),
  } as Attempt
}

test('officialSourceUrlFromQuestion prefers sourceUrl then notes Source links', () => {
  assert.equal(
    officialSourceUrlFromQuestion({
      sourceUrl: 'https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html',
    }),
    'https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html',
  )
  assert.equal(
    officialSourceUrlFromQuestion({
      explanation:
        'IAM users. Source: https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html',
    }),
    'https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html',
  )
  assert.equal(officialSourceUrlFromQuestion({ explanation: 'No link' }), undefined)
})

test('collectRecentMisses surfaces stem, choice contrast, domain/tags, and source', () => {
  const attempt = attemptWithPayload({
    questions: [
      {
        id: 'q1',
        type: 'multiple_choice',
        stem: 'What is IAM?',
        options: ['Identity service', 'Billing tool', 'CDN', 'DNS'],
        correctIndex: 0,
        correctAnswer: 'Identity service',
        domainNumber: 2,
        tags: ['IAM', 'security'],
        sourceUrl:
          'https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html',
      },
      {
        id: 'q2',
        type: 'multiple_choice',
        stem: 'What is S3?',
        options: ['Object storage', 'Block storage'],
        correctIndex: 0,
        correctAnswer: 'Object storage',
      },
    ],
    answers: {
      q1: 'Billing tool',
      q2: 'Object storage',
    },
  })

  const misses = collectRecentMisses([attempt])
  assert.equal(misses.length, 1)
  assert.equal(misses[0].stem, 'What is IAM?')
  assert.equal(misses[0].userAnswer, 'Billing tool')
  assert.equal(misses[0].correctAnswer, 'Identity service')
  assert.equal(misses[0].domainLabel, 'Domain 2')
  assert.deepEqual(misses[0].tags, ['IAM', 'security'])
  assert.equal(
    misses[0].sourceUrl,
    'https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html',
  )

  const block = formatMissesForPersonalization(misses)
  assert.match(block, /Recent practice misses/)
  assert.match(block, /Chose: Billing tool \| Correct: Identity service/)
  assert.match(block, /Domain\/tags: Domain 2; IAM, security/)
  assert.match(block, /Source: https:\/\/docs\.aws\.amazon\.com\/IAM/)
  assert.match(block, /suggest one targeted practice drill/)
})

test('collectRecentMisses skips correct objective items', () => {
  const attempt = attemptWithPayload({
    questions: [
      {
        id: 'q1',
        type: 'multiple_choice',
        stem: 'What is S3?',
        options: ['Object storage', 'Block storage'],
        correctIndex: 0,
      },
    ],
    answers: { q1: 'Object storage' },
  })
  assert.deepEqual(collectRecentMisses([attempt]), [])
})
