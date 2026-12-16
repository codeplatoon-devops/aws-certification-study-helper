import assert from 'node:assert/strict'
import { test } from 'node:test'
import { excerptLooksCutOff, searchOfficialKnowledge } from './officialKnowledge.ts'

test('a Region question uses the validated bank fact, not a cut-off upload', () => {
  const hits = searchOfficialKnowledge('What is an AWS Region?')
  assert.ok(hits.length > 0)
  assert.match(hits[0].fact, /Regions contain Availability Zones/)
  assert.equal(
    hits[0].sourceUrl,
    'https://docs.aws.amazon.com/whitepapers/latest/aws-overview/global-infrastructure.html',
  )
  assert.equal(hits.some((hit) => /correct answer|option [A-D]/i.test(hit.fact)), false)
})

test('an unrelated question does not invent a bank fact', () => {
  assert.deepEqual(searchOfficialKnowledge('zzzz quantum knitting'), [])
})

test('a CloudTrail quiz can ground on official AWS documentation excerpts', () => {
  const hits = searchOfficialKnowledge('Quiz me on CloudTrail', 5)
  assert.ok(hits.length > 0)
  assert.match(hits[0].fact, /CloudTrail/i)
  assert.match(hits[0].sourceUrl, /cloudtrail|CloudWatch/i)
})

test('Explain seeds do not rank EC2 concepts URLs over CloudTrail facts', () => {
  const hits = searchOfficialKnowledge(
    'Explain CloudTrail like I am new. Keep it short and cite the source.',
    5,
  )
  assert.ok(hits.length > 0)
  assert.match(hits[0].fact, /CloudTrail/i)
  assert.equal(
    hits.some((hit) => /ec2\.amazonaws\.com.*concepts/i.test(hit.sourceUrl)),
    false,
  )
})

test('a cut-off smoke excerpt is detected', () => {
  assert.equal(
    excerptLooksCutOff(
      'An AWS Region is a separate geographic area where AWS clusters data centers. Each Region contains multipl',
    ),
    true,
  )
  assert.equal(
    excerptLooksCutOff('Regions contain Availability Zones.'),
    false,
  )
})
