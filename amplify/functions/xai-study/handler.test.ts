import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { handler } from './handler.ts'
import { installChatModelForTests } from './callChatModel.ts'

const CORRECT =
  'AWS secures the cloud infrastructure and the customer secures what they put in the cloud'
const S3 = 'Amazon S3 Standard is designed for frequently accessed data'
const IA = 'S3 Standard-Infrequent Access has a lower storage price and a retrieval fee'
const IAM = 'IAM users should follow least privilege'

const CONTEXT = `[src-1] Source: domain-1.md
${CORRECT}.
${S3}.
${IA}.
${IAM}.`

function mc(stem: string, key: string, evidence: string) {
  return {
    type: 'multiple_choice',
    stem,
    options: [
      'the customer secures the physical data centers',
      key,
      'AWS secures the guest operating system',
      'security is entirely the customer responsibility',
    ],
    correctAnswer: key,
    correctIndex: 1,
    evidenceQuote: evidence,
    explanation: `${key}.`,
  }
}

const GENERATED = [
  mc('The AWS shared responsibility model means:', CORRECT, CORRECT),
  mc('Which S3 class is for frequently accessed data?', S3, S3),
  mc('Which S3 class has a retrieval fee?', IA, IA),
  mc('Which IAM practice should users follow?', IAM, IAM),
]

afterEach(() => {
  installChatModelForTests(null)
})

test('generatePracticeTest does not return an unaudited multiple-choice item', async () => {
  installChatModelForTests(async (system, user) => {
    if (system.includes('independent AWS certification exam auditor')) {
      const blocks = [
        ...user.matchAll(
          /<question id="([^"]+)">\n([\s\S]*?)\nA\)/g,
        ),
      ]
      return JSON.stringify({
        answers: blocks.map((match) => {
          const id = match[1]
          const stem = match[2] ?? ''
          const disagreed = stem.includes('Which IAM practice should users follow?')
          return {
            id,
            choice: disagreed ? 'A' : 'B',
            alsoCorrect: [],
            reason: disagreed ? 'disagreed' : 'material',
          }
        }),
      })
    }
    return JSON.stringify({ questions: GENERATED })
  })

  const result = (await handler({
    fieldName: 'generatePracticeTest',
    arguments: {
      scope: 'CLF-C02 shared responsibility',
      context: CONTEXT,
      questionCount: 4,
    },
  })) as { questions: Array<{ stem: string; type: string }> }

  assert.ok(result.questions.length >= 3)
  assert.equal(
    result.questions.some(
      (question) => question.stem === 'Which IAM practice should users follow?',
    ),
    false,
  )
  assert.equal(
    result.questions.every((question) => question.type === 'multiple_choice'),
    true,
  )
})
