import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Attempt } from './attempts.ts'
import {
  buildWeakDomainExplainSeed,
  formatExplainPrompt,
  formatWeakDomainPrompt,
  handoffTopicFromExplainSeed,
} from './tutorSeed.ts'

test('formatExplainPrompt includes miss facts and official source for the hand-off', () => {
  const prompt = formatExplainPrompt({
    scope: 'CLF Domain 2',
    stem: 'What is IAM?',
    userAnswer: 'A billing dashboard',
    correctAnswer: 'Identity and Access Management',
    domainLabel: 'Domain 2',
    tags: ['IAM', 'security'],
    sourceUrl:
      'https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html',
    explanation: 'IAM manages users and permissions.',
  })

  assert.match(prompt, /missed practice question/)
  assert.match(prompt, /contrast my choice with the correct one/)
  assert.match(prompt, /one targeted practice drill/)
  assert.match(prompt, /Do not invent AWS facts/)
  assert.match(prompt, /Question: What is IAM\?/)
  assert.match(prompt, /My answer: A billing dashboard/)
  assert.match(prompt, /Correct answer: Identity and Access Management/)
  assert.match(prompt, /Domain\/tags: Domain 2; IAM, security/)
  assert.match(
    prompt,
    /Official source: https:\/\/docs\.aws\.amazon\.com\/IAM\/latest\/UserGuide\/introduction\.html/,
  )
  assert.match(prompt, /Provided explanation: IAM manages users/)
})

test('formatExplainPrompt drops an unofficial source URL', () => {
  const prompt = formatExplainPrompt({
    scope: 'CLF Domain 3',
    stem: 'Which AWS database service is Amazon Redshift?',
    userAnswer: 'Amazon S3 Glacier',
    sourceUrl: 'https://www.sisense.com/glossary/redshift-database/',
  })
  assert.equal(prompt.includes('sisense.com'), false)
  assert.equal(prompt.includes('Official source:'), false)
})

test('handoffTopicFromExplainSeed prefers domain then tags then scope', () => {
  assert.equal(
    handoffTopicFromExplainSeed({
      stem: 'x',
      userAnswer: 'y',
      scope: 'CLF practice',
      domainLabel: 'Domain 2',
      tags: ['IAM'],
    }),
    'Domain 2',
  )
  assert.equal(
    handoffTopicFromExplainSeed({
      stem: 'x',
      userAnswer: 'y',
      scope: 'CLF practice',
      tags: ['IAM'],
    }),
    'IAM',
  )
  assert.equal(
    handoffTopicFromExplainSeed({
      stem: 'x',
      userAnswer: 'y',
      scope: 'CLF Domain 1',
    }),
    'CLF Domain 1',
  )
})

test('formatWeakDomainPrompt includes domain, misses, and official sources', () => {
  const prompt = formatWeakDomainPrompt({
    kind: 'weak_domain',
    domainLabel: 'Domain 2: Security',
    scope: 'Domain 2: Security',
    tags: ['IAM'],
    misses: [
      {
        stem: 'What is IAM?',
        userAnswer: 'Billing',
        correctAnswer: 'Identity service',
        domainLabel: 'Domain 2',
        tags: ['IAM'],
        sourceUrl:
          'https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html',
      },
    ],
  })

  assert.match(prompt, /weakest domain/)
  assert.match(prompt, /Weakest domain\/topic: Domain 2: Security/)
  assert.match(prompt, /Related tags: IAM/)
  assert.match(prompt, /Stem: What is IAM\?/)
  assert.match(prompt, /My answer: Billing/)
  assert.match(prompt, /Correct answer: Identity service/)
  assert.match(
    prompt,
    /Official sources to prefer:[\s\S]*docs\.aws\.amazon\.com\/IAM/,
  )
  assert.match(prompt, /practice drill focused on Domain 2: Security/)
})

test('buildWeakDomainExplainSeed picks matching misses for the weak topic', () => {
  const weakAttempt = {
    id: 'a1',
    scope: 'CLF Domain 2',
    scorePercent: 40,
    questionCount: 2,
    topicsJson: '["Domain 2: Security"]',
    completedAt: '2026-12-02T12:00:00.000Z',
    payloadJson: JSON.stringify({
      questions: [
        {
          id: 'q1',
          type: 'multiple_choice',
          stem: 'What is IAM?',
          options: ['Identity', 'Billing'],
          correctIndex: 0,
          domainNumber: 2,
          tags: ['IAM'],
          sourceUrl:
            'https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html',
        },
      ],
      answers: { q1: 'Billing' },
    }),
  } as Attempt

  const seed = buildWeakDomainExplainSeed(
    [weakAttempt],
    'Domain 2: Security',
  )
  assert.ok(seed)
  assert.equal(seed!.kind, 'weak_domain')
  assert.equal(seed!.domainLabel, 'Domain 2: Security')
  assert.equal(seed!.misses.length, 1)
  assert.equal(seed!.misses[0].stem, 'What is IAM?')
  assert.equal(
    seed!.misses[0].sourceUrl,
    'https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html',
  )
  assert.equal(handoffTopicFromExplainSeed(seed!), 'Domain 2: Security')

  const prompt = formatExplainPrompt(seed!)
  assert.match(prompt, /Weakest domain\/topic: Domain 2: Security/)
  assert.match(prompt, /Official source: https:\/\/docs\.aws\.amazon\.com\/IAM/)
})

test('buildWeakDomainExplainSeed returns null for blank topic', () => {
  assert.equal(buildWeakDomainExplainSeed([], '  '), null)
})

test('buildWeakDomainExplainSeed does not stuff unrelated misses when topic filter is empty', () => {
  const otherDomain = {
    id: 'a2',
    scope: 'CLF Domain 1',
    scorePercent: 40,
    questionCount: 1,
    topicsJson: '["Domain 1: Cloud Concepts"]',
    completedAt: '2026-12-02T12:00:00.000Z',
    payloadJson: JSON.stringify({
      questions: [
        {
          id: 'q1',
          type: 'multiple_choice',
          stem: 'What is an AWS Region?',
          options: ['Geography', 'Billing'],
          correctIndex: 0,
          domainNumber: 1,
          tags: ['Regions'],
        },
      ],
      answers: { q1: 'Billing' },
    }),
  } as Attempt

  const seed = buildWeakDomainExplainSeed(
    [otherDomain],
    'Domain 2: Security',
  )
  assert.ok(seed)
  assert.equal(seed!.kind, 'weak_domain')
  assert.equal(seed!.domainLabel, 'Domain 2: Security')
  assert.deepEqual(seed!.misses, [])
  const prompt = formatExplainPrompt(seed!)
  assert.match(prompt, /do not have structured miss details/i)
})
