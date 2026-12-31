import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Attempt } from './attempts.ts'
import {
  collectRecentMisses,
  filterMissesForTopic,
  formatMissesForPersonalization,
  formatMissesPointerForPersonalization,
  formatRecentMissToolBlock,
  officialSourceUrlFromQuestion,
  type AttemptMiss,
} from './attemptMisses.ts'
import { createSourceIdFactory } from './tutorSources.ts'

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
  assert.equal(
    officialSourceUrlFromQuestion({
      sourceUrl: 'https://www.sisense.com/glossary/redshift-database/',
    }),
    undefined,
  )
  assert.equal(
    officialSourceUrlFromQuestion({
      notes:
        'Source: https://example.com/not-aws and https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html',
    }),
    'https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html',
  )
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

test('filterMissesForTopic matches domain label, tags, or scope', () => {
  const misses: AttemptMiss[] = [
    {
      stem: 'IAM?',
      userAnswer: 'Billing',
      correctAnswer: 'Identity',
      domainLabel: 'Domain 2',
      tags: ['IAM'],
      scope: 'CLF Domain 2',
    },
    {
      stem: 'S3?',
      userAnswer: 'Block',
      correctAnswer: 'Object',
      domainLabel: 'Domain 1',
      tags: ['S3'],
      scope: 'CLF Domain 1',
    },
  ]
  assert.equal(filterMissesForTopic(misses, 'Domain 2: Security').length, 1)
  assert.equal(filterMissesForTopic(misses, 'Domain 2: Security')[0].stem, 'IAM?')
  assert.equal(filterMissesForTopic(misses, 'IAM').length, 1)
  assert.equal(filterMissesForTopic(misses, 'CLF Domain 1').length, 1)
})

test('formatRecentMissToolBlock tags misses with citable external sources', () => {
  const misses = collectRecentMisses([
    attemptWithPayload({
      questions: [
        {
          id: 'q1',
          type: 'multiple_choice',
          stem: 'What is IAM?',
          options: ['Identity service', 'Billing tool'],
          correctIndex: 0,
          correctAnswer: 'Identity service',
          domainNumber: 2,
          tags: ['IAM'],
          sourceUrl:
            'https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html',
        },
      ],
      answers: { q1: 'Billing tool' },
    }),
  ])
  const { block, sources } = formatRecentMissToolBlock(
    misses,
    createSourceIdFactory(3),
  )
  assert.match(block, /### Tool: recent_miss/)
  assert.match(block, /\[src-3\] Missed question: What is IAM\?/)
  assert.match(block, /Student chose: Billing tool/)
  assert.match(block, /Correct: Identity service/)
  assert.match(block, /Domain: Domain 2/)
  assert.match(
    block,
    /Official source: https:\/\/docs\.aws\.amazon\.com\/IAM\/latest\/UserGuide\/introduction\.html/,
  )
  assert.equal(sources.length, 1)
  assert.equal(sources[0].id, 'src-3')
  assert.equal(sources[0].kind, 'external')
  assert.equal(
    sources[0].href,
    'https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html',
  )
  assert.match(sources[0].label, /Practice miss \(Domain 2\)/)
})

test('formatRecentMissToolBlock uses profile kind when no official URL', () => {
  const misses = collectRecentMisses([
    attemptWithPayload({
      questions: [
        {
          id: 'q1',
          type: 'multiple_choice',
          stem: 'What is S3?',
          options: ['Object storage', 'CDN'],
          correctIndex: 0,
          correctAnswer: 'Object storage',
        },
      ],
      answers: { q1: 'CDN' },
    }),
  ])
  const { block, sources } = formatRecentMissToolBlock(
    misses,
    createSourceIdFactory(),
  )
  assert.match(block, /\[src-1\] Missed question: What is S3\?/)
  assert.equal(block.includes('Official source:'), false)
  assert.equal(sources[0].kind, 'profile')
  assert.equal(sources[0].href, '/settings')
})

test('formatRecentMissToolBlock is empty when there are no misses', () => {
  const { block, sources } = formatRecentMissToolBlock([], () => 'src-9')
  assert.equal(block, '')
  assert.deepEqual(sources, [])
})

test('formatMissesPointerForPersonalization is a short cite pointer', () => {
  assert.equal(formatMissesPointerForPersonalization(0), '')
  const pointer = formatMissesPointerForPersonalization(2)
  assert.match(pointer, /Recent practice misses \(2\)/)
  assert.match(pointer, /Tool: recent_miss/)
  assert.equal(pointer.includes('Stem:'), false)
})
