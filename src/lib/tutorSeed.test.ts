import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatExplainPrompt } from './tutorSeed.ts'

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
