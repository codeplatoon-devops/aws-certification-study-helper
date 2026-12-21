import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  CERT_DOMAINS,
  domainFromScope,
  domainNumberForItem,
  domainsForTrack,
  FULL_EXAM_QUESTIONS,
  fullExamQuotas,
  scopeFromDomain,
} from './domains.ts'

test('CLF has four domains and AIF has five', () => {
  assert.equal(domainsForTrack('clf').length, 4)
  assert.equal(domainsForTrack('aif').length, 5)
  assert.equal(CERT_DOMAINS[0].title, 'Cloud Concepts')
  assert.equal(domainsForTrack('aif')[4].title, 'Security, Compliance, and Governance for AI Solutions')
})

test('scope round-trips to the same domain', () => {
  for (const domain of CERT_DOMAINS) {
    assert.deepEqual(domainFromScope(scopeFromDomain(domain)), domain)
  }
})

test('short track names still match', () => {
  assert.equal(domainFromScope('CLF Domain 2 security review')?.title, 'Security and Compliance')
  assert.equal(domainFromScope('AIF domain 5')?.number, 5)
})

test('CLF and AIF domain weights each total 100', () => {
  assert.equal(
    domainsForTrack('clf').reduce((sum, domain) => sum + domain.weight, 0),
    100,
  )
  assert.equal(
    domainsForTrack('aif').reduce((sum, domain) => sum + domain.weight, 0),
    100,
  )
})

test('a full exam is 65 questions in the public domain weights', () => {
  assert.equal(FULL_EXAM_QUESTIONS, 65)
  const clf = fullExamQuotas('clf')
  assert.deepEqual(
    clf.map((row) => row.count),
    [16, 19, 22, 8],
  )
  assert.equal(
    clf.reduce((sum, row) => sum + row.count, 0),
    65,
  )
  const aif = fullExamQuotas('aif')
  assert.deepEqual(
    aif.map((row) => row.count),
    [13, 16, 18, 9, 9],
  )
  assert.equal(
    aif.reduce((sum, row) => sum + row.count, 0),
    65,
  )
})

test('chapter text and out-of-range domains do not match', () => {
  assert.equal(domainFromScope('Chapter 12 cloud concepts'), null)
  assert.equal(domainFromScope('15 questions on billing'), null)
  assert.equal(domainFromScope('CLF Domain 9'), null)
  assert.equal(domainFromScope('AIF Domain 0'), null)
})

test('domainNumberForItem reads an explicit domain and leaves topic text untagged', () => {
  assert.equal(
    domainNumberForItem({ cert: 'clf', domain: 'Cloud Concepts' }),
    1,
  )
  assert.equal(domainNumberForItem({ cert: 'aif', domain: 'Domain 1' }), 1)
  assert.equal(
    domainNumberForItem({ cert: 'clf', domain: 'CLF-C02 Domain 4' }),
    4,
  )
  assert.equal(
    domainNumberForItem({ cert: 'clf', domain: '4. Billing, Pricing, and Support' }),
    4,
  )
  assert.equal(domainNumberForItem({ cert: 'clf', domainNumber: 2, domain: 'Domain 4' }), 2)
  assert.equal(
    domainNumberForItem({ cert: 'clf', tags: ['Domain 3', 's3'] }),
    3,
  )
  assert.equal(domainNumberForItem({ cert: 'clf', notes: 'domain: 2' }), 2)
  assert.equal(domainNumberForItem({ cert: 'clf', tags: ['s3', 'reliability'] }), null)
  assert.equal(
    domainNumberForItem({
      cert: 'aif',
      tags: ['fairness', 'metrics', 'bias'],
      notes: 'The specific context and potential harms relevant to the application domain.',
    }),
    null,
  )
  assert.equal(
    domainNumberForItem({
      cert: 'clf',
      notes:
        'Spot-check 2026-12-12. The keyed answer matches current IAM: users, groups, roles, policies, least privilege, and temporary credentials for applications.',
    }),
    null,
  )
  assert.equal(domainNumberForItem({ cert: 'clf', domain: 'Domain 5' }), null)
  assert.equal(domainNumberForItem({ cert: 'aif', domain: 'Cloud Concepts' }), null)
  assert.equal(domainNumberForItem({ cert: 'clf', domainNumber: null, domain: '' }), null)
})
