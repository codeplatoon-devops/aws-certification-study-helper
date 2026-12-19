import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  alreadyTagged,
  buildDomainTagPrompt,
  parseDomainTagVerdict,
  resolveDomainTagModel,
  tagDecision,
  writableDomainNumber,
} from './bankDomainTag.ts'

test('resolveDomainTagModel defaults to Nova Pro and fails closed when blank', () => {
  assert.equal(resolveDomainTagModel({}), 'amazon.nova-pro-v1:0')
  assert.equal(
    resolveDomainTagModel({ DOMAIN_TAG_MODEL: 'amazon.nova-micro-v1:0' }),
    'amazon.nova-micro-v1:0',
  )
  assert.throws(() => resolveDomainTagModel({ DOMAIN_TAG_MODEL: '  ' }), /DOMAIN_TAG_MODEL/)
})

test('prompt includes cert domains, stem, options, tags, and explanation', () => {
  const prompt = buildDomainTagPrompt({
    cert: 'clf',
    stem: 'What is the AWS shared responsibility model?',
    options: ['Customer owns everything', 'AWS and customer share duties'],
    tags: ['shared-responsibility-model'],
    explanation: 'AWS is responsible for the cloud.',
  })
  assert.match(prompt.system, /JSON only/)
  assert.match(prompt.user, /CLF-C02/)
  assert.match(prompt.user, /Security and Compliance/)
  assert.match(prompt.user, /shared responsibility model/)
  assert.match(prompt.user, /shared-responsibility-model/)
  assert.match(prompt.user, /AWS is responsible for the cloud/)
  assert.equal(prompt.user.includes('AIF-C01'), false)
})

test('high confidence plus a valid domain is writable', () => {
  const verdict = parseDomainTagVerdict(
    '{"domainNumber":2,"confidence":"high","reason":"IAM"}',
  )
  assert.equal(writableDomainNumber('clf', verdict), 2)
})

test('medium or low confidence writes nothing', () => {
  assert.equal(
    writableDomainNumber(
      'clf',
      parseDomainTagVerdict('{"domainNumber":2,"confidence":"medium","reason":"maybe"}'),
    ),
    null,
  )
  assert.equal(
    writableDomainNumber(
      'clf',
      parseDomainTagVerdict('{"domainNumber":2,"confidence":"low","reason":"guess"}'),
    ),
    null,
  )
})

test('out-of-range domain writes nothing', () => {
  assert.equal(
    writableDomainNumber(
      'clf',
      parseDomainTagVerdict('{"domainNumber":5,"confidence":"high","reason":"no"}'),
    ),
    null,
  )
  assert.equal(
    writableDomainNumber(
      'aif',
      parseDomainTagVerdict('{"domainNumber":5,"confidence":"high","reason":"ok"}'),
    ),
    5,
  )
})

test('bad JSON writes nothing', () => {
  assert.equal(writableDomainNumber('clf', parseDomainTagVerdict('not json')), null)
})

test('non-integer domainNumber values write nothing', () => {
  for (const payload of [
    '{"domainNumber":true,"confidence":"high","reason":"coerced"}',
    '{"domainNumber":null,"confidence":"high","reason":"missing"}',
    '{"domainNumber":"2","confidence":"high","reason":"string"}',
    '{"domainNumber":[2],"confidence":"high","reason":"array"}',
  ]) {
    const verdict = parseDomainTagVerdict(payload)
    assert.equal(verdict.domainNumber, null)
    assert.equal(writableDomainNumber('clf', verdict), null)
  }
})

test('non-string or non-canonical confidence writes nothing', () => {
  for (const payload of [
    '{"domainNumber":2,"confidence":["high"],"reason":"array"}',
    '{"domainNumber":2,"confidence":"High","reason":"case"}',
    '{"domainNumber":2,"confidence":true,"reason":"bool"}',
  ]) {
    const verdict = parseDomainTagVerdict(payload)
    assert.equal(verdict.confidence, '')
    assert.equal(writableDomainNumber('clf', verdict), null)
  }
})

test('already tagged rows are skipped', () => {
  assert.equal(alreadyTagged('clf', 2), true)
  assert.equal(alreadyTagged('clf', 5), false)
  assert.equal(alreadyTagged('clf', null), false)
  assert.equal(alreadyTagged('clf', '2'), false)
  assert.equal(alreadyTagged('clf', true), false)
  const decision = tagDecision({
    cert: 'clf',
    currentDomain: 2,
    verdict: { domainNumber: 3, confidence: 'high', reason: 'new' },
    dryRun: false,
  })
  assert.deepEqual(decision, { action: 'skip', domainNumber: 2 })
})

test('invalid stored domains are not treated as tagged', () => {
  assert.equal(alreadyTagged('clf', 5), false)
  assert.equal(alreadyTagged('aif', 5), true)
  const unsure = tagDecision({
    cert: 'clf',
    currentDomain: 5,
    verdict: { domainNumber: null, confidence: 'low', reason: 'unsure' },
    dryRun: false,
  })
  assert.deepEqual(unsure, { action: 'leave', domainNumber: null })
  const retag = tagDecision({
    cert: 'clf',
    currentDomain: 5,
    verdict: { domainNumber: 2, confidence: 'high', reason: 'IAM' },
    dryRun: false,
  })
  assert.deepEqual(retag, { action: 'write', domainNumber: 2 })
})

test('dry-run does not write a high-confidence domain', () => {
  const decision = tagDecision({
    cert: 'clf',
    currentDomain: null,
    verdict: { domainNumber: 4, confidence: 'high', reason: 'billing' },
    dryRun: true,
  })
  assert.deepEqual(decision, { action: 'leave', domainNumber: 4 })
})

test('live high-confidence result writes', () => {
  const decision = tagDecision({
    cert: 'aif',
    currentDomain: null,
    verdict: { domainNumber: 4, confidence: 'high', reason: 'bias' },
    dryRun: false,
  })
  assert.deepEqual(decision, { action: 'write', domainNumber: 4 })
})
