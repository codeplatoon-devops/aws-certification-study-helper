import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  CERT_DOMAINS,
  domainFromScope,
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
