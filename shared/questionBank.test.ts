import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  clfOutOfScopeServices,
  currencyNote,
  lifecycleNote,
  productLifecycleFlags,
  strongestLifecycleStatus,
} from './bankCurrency.ts'
import {
  assertRequiredHeaders,
  detectMultiSelect,
  drawableItems,
  isDrawableStatus,
  parseBankRow,
  parseCsv,
  sanitizeBankText,
} from './questionBank.ts'

const SINGLE = {
  question_number: '1',
  question: 'Which service is object storage?',
  correct_choices: '["Amazon S3."]',
  incorrect_choices: '["Amazon EBS.", "Amazon EFS.", "AWS Snowball."]',
  metadata: '{"source":"fixture"}',
  explanations: '[]',
  tags: '["s3"]',
  cert: 'clf',
}

const MULTI = {
  question_number: '2',
  question: 'Which actions support responsible AI? (Choose TWO)',
  correct_choices:
    '["Implement regular bias audits.", "Establish human review for high-impact decisions."]',
  incorrect_choices:
    '["Disable all logging.", "Ignore demographic performance gaps."]',
  metadata: '{}',
  explanations: '[]',
  tags: '["responsible-ai"]',
  cert: 'aif',
}

test('sanitizeBankText turns br tags into newlines and strips markup', () => {
  assert.equal(
    sanitizeBankText('Scenario text. <br/> What is best?'),
    'Scenario text.\nWhat is best?',
  )
  assert.equal(sanitizeBankText('A <b>bold</b> option'), 'A bold option')
  assert.equal(sanitizeBankText('  keep   spaces  '), 'keep   spaces')
  assert.equal(
    sanitizeBankText('Create a bucket named <bucket-name> in <region>.'),
    'Create a bucket named <bucket-name> in <region>.',
  )
})

test('parseBankRow accepts single-select CCP-shaped rows', () => {
  const result = parseBankRow(SINGLE)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.question.multiSelect, false)
  assert.deepEqual(result.question.correctIndexes, [0])
  assert.equal(result.question.options.length, 4)
  assert.equal(result.question.cert, 'clf')
})

test('parseBankRow strips br tags from stems and keeps Choose TWO detection', () => {
  const result = parseBankRow({
    ...MULTI,
    question:
      'A company needs two controls. <br/> Which actions support responsible AI? (Choose TWO)',
  })
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.match(result.question.stem, /Choose TWO/)
  assert.doesNotMatch(result.question.stem, /<br/i)
  assert.equal(result.question.multiSelect, true)
  assert.deepEqual(result.question.correctIndexes, [0, 1])
})

test('parseBankRow detects multi-select from Choose TWO and correct count', () => {
  assert.equal(detectMultiSelect(MULTI.question, 2), true)
  assert.equal(detectMultiSelect('Choose TWO', 1), false)
  const result = parseBankRow(MULTI)
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.equal(result.question.multiSelect, true)
  assert.deepEqual(result.question.correctIndexes, [0, 1])
})

test('parseBankRow rejects a Choose TWO stem with one correct choice', () => {
  const result = parseBankRow({
    ...SINGLE,
    question: 'Which service stores objects? (Choose TWO)',
  })
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.match(result.issues.map((issue) => issue.reason).join(' '), /choose 2/)
})

test('parseBankRow rejects empty stem and bad JSON', () => {
  const empty = parseBankRow({ ...SINGLE, question: '  ' })
  assert.equal(empty.ok, false)
  const bad = parseBankRow({ ...SINGLE, correct_choices: 'not-json' })
  assert.equal(bad.ok, false)
})

test('parseBankRow rejects duplicate options', () => {
  const dup = parseBankRow({
    ...SINGLE,
    incorrect_choices: '["Amazon S3.", "Amazon EBS."]',
  })
  assert.equal(dup.ok, false)
})

test('parseCsv keeps commas inside an unquoted question', () => {
  const csv = `question_number,question,correct_choices,incorrect_choices,metadata,explanations,tags
181,Which service builds, trains, and deploys models?,"[""Amazon SageMaker.""]","[""AWS Batch.""]","{}","[]","[]"
`
  const { rows } = parseCsv(csv)
  const parsed = parseBankRow(rows[0] as typeof SINGLE)
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  assert.equal(
    parsed.question.stem,
    'Which service builds, trains, and deploys models?',
  )
  assert.deepEqual(parsed.question.correctChoices, ['Amazon SageMaker.'])
})

test('parseCsv + headers gate', () => {
  const csv = `question_number,question,correct_choices,incorrect_choices,metadata,explanations,tags
1,"Stem?","[""A.""]","[""B.""]","{}","[]","[]"
`
  const { headers, rows } = parseCsv(csv)
  assert.deepEqual(assertRequiredHeaders(headers), [])
  assert.equal(rows.length, 1)
  const parsed = parseBankRow(rows[0] as typeof SINGLE)
  assert.equal(parsed.ok, true)
})

test('CLF currency flags only official out-of-scope service names', () => {
  assert.deepEqual(clfOutOfScopeServices('Use AWS CodeDeploy for the fleet.'), [
    'AWS CodeDeploy',
  ])
  assert.deepEqual(clfOutOfScopeServices('Amazon Personalize recommends products.'), [
    'Amazon Personalize',
  ])
  assert.deepEqual(clfOutOfScopeServices('Amazon S3 stores objects.'), [])
  assert.match(currencyNote(['AWS CodeDeploy']), /CLF-C02/)
  assert.match(currencyNote(['AWS CodeDeploy']), /clf-02-out-of-scope-services/)
})

test('full-shutdown names retire and in-scope names do not', () => {
  assert.equal(
    strongestLifecycleStatus(productLifecycleFlags('Amazon Pinpoint sends the campaign.')),
    'retire',
  )
  assert.equal(productLifecycleFlags('pinpoint the root cause').length, 0)
  assert.equal(productLifecycleFlags('Amazon Inspector scans the account.').length, 0)
  assert.equal(productLifecycleFlags('AWS WAF filters requests.').length, 0)
})

test('retired products are retired and renamed calculators need edit', () => {
  const retired = productLifecycleFlags('Use AWS OpsWorks and Elastic Transcoder.')
  assert.equal(strongestLifecycleStatus(retired), 'retire')
  const calculator = productLifecycleFlags(
    'Estimate the bill with the Simple Monthly Calculator.',
  )
  assert.equal(strongestLifecycleStatus(calculator), 'needs_edit')
  assert.equal(productLifecycleFlags('Build a data pipeline in AWS Glue.').length, 0)
  assert.match(lifecycleNote(calculator), /Pricing Calculator/)
  const renamed = productLifecycleFlags('Amazon Elasticsearch Service stores logs.')
  assert.equal(strongestLifecycleStatus(renamed), 'needs_edit')
  assert.match(lifecycleNote(renamed), /OpenSearch/)
  assert.equal(productLifecycleFlags('Amazon EMR runs Spark.').length, 0)
  const scheduled = productLifecycleFlags('Scheduled RIs cannot be exchanged.')
  assert.equal(strongestLifecycleStatus(scheduled), 'needs_edit')
  assert.match(lifecycleNote(scheduled), /no longer sells/)
  const cloudendure = productLifecycleFlags('CloudEndure Disaster Recovery mirrors a Region.')
  assert.equal(strongestLifecycleStatus(cloudendure), 'needs_edit')
  assert.match(lifecycleNote(cloudendure), /Elastic Disaster Recovery/)
  const sageMaker = productLifecycleFlags('Amazon SageMaker Model Registry tracks models.')
  assert.equal(strongestLifecycleStatus(sageMaker), 'needs_edit')
  assert.match(lifecycleNote(sageMaker), /SageMaker AI/)
  assert.equal(productLifecycleFlags('Amazon SageMaker AI Model Registry tracks models.').length, 0)
  const health = productLifecycleFlags('Open the Personal Health Dashboard.')
  assert.equal(strongestLifecycleStatus(health), 'needs_edit')
  assert.match(lifecycleNote(health), /AWS Health/)
  assert.equal(productLifecycleFlags('AWS Health Dashboard shows events.').length, 0)
  const events = productLifecycleFlags('AWS CloudWatch Events routes findings.')
  assert.equal(strongestLifecycleStatus(events), 'needs_edit')
  assert.match(lifecycleNote(events), /EventBridge/)
  const glacier = productLifecycleFlags('Amazon Glacier stores archives.')
  assert.equal(strongestLifecycleStatus(glacier), 'needs_edit')
  assert.match(lifecycleNote(glacier), /S3 Glacier/)
  assert.equal(productLifecycleFlags('Amazon S3 Glacier Deep Archive stores archives.').length, 0)
  const directConnect = productLifecycleFlags('Amazon Direct Connect links a data center.')
  assert.equal(strongestLifecycleStatus(directConnect), 'needs_edit')
  assert.match(lifecycleNote(directConnect), /AWS Direct Connect/)
  assert.equal(productLifecycleFlags('AWS Direct Connect links a data center.').length, 0)
  const classic = productLifecycleFlags('EC2 ClassicLink connects a VPC.')
  assert.equal(strongestLifecycleStatus(classic), 'needs_edit')
})

test('only valid manifest items are drawable', () => {
  const items = drawableItems({
    cert: 'clf',
    items: [
      { id: 'a', status: 'valid', file: 'f.csv', question_number: 1 },
      { id: 'b', status: 'pending_review', file: 'f.csv', question_number: 2 },
      { id: 'c', status: 'retire', file: 'f.csv', question_number: 3 },
      { id: 'd', status: 'needs_edit', file: 'f.csv', question_number: 4 },
    ],
  })
  assert.deepEqual(
    items.map((i) => i.id),
    ['a'],
  )
  assert.equal(isDrawableStatus('valid'), true)
  assert.equal(isDrawableStatus('quarantined'), false)
})
