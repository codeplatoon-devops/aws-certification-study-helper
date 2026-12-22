import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  deriveStructuredRationales,
  splitBlobByWrongOptions,
} from './deriveStructuredRationales.ts'
import { parseBankRow } from '../questionBank.ts'

test('splitBlobByWrongOptions maps sentences to wrong options by service name', () => {
  const blob =
    'SageMaker AI Ground Truth labels data. Macie discovers sensitive data. Artifact provides compliance reports. CloudWatch monitors metrics.'
  const wrong = [
    'Amazon Macie.',
    'AWS Artifact.',
    'Amazon CloudWatch.',
  ]
  const map = splitBlobByWrongOptions(blob, wrong)
  assert.match(map.get('Amazon Macie.') ?? '', /Macie/)
  assert.match(map.get('AWS Artifact.') ?? '', /Artifact/)
  assert.match(map.get('Amazon CloudWatch.') ?? '', /CloudWatch/)
})

test('deriveStructuredRationales uses exact option strings as wrongOptionReasons keys', () => {
  const row = {
    question_number: '2',
    question: 'Which AWS service labels data?',
    correct_choices: '["Amazon SageMaker AI Ground Truth."]',
    incorrect_choices:
      '["Amazon Macie.","AWS Artifact.","Amazon CloudWatch."]',
    metadata: '{}',
    explanations:
      '["SageMaker AI Ground Truth labels datasets. Macie discovers sensitive data. Artifact provides compliance reports. CloudWatch monitors metrics."]',
    tags: '[]',
    cert: 'aif',
  }
  const parsed = parseBankRow(row)
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  const structured = deriveStructuredRationales(parsed.question)
  assert.match(structured.whyCorrect, /Ground Truth|labels/i)
  assert.ok(structured.wrongOptionReasons['Amazon Macie.'])
  assert.ok(structured.wrongOptionReasons['AWS Artifact.'])
  assert.ok(structured.wrongOptionReasons['Amazon CloudWatch.'])
  assert.equal(Object.keys(structured.wrongOptionReasons).length, 3)
})