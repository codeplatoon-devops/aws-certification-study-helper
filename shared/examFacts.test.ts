import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CERT_TRACKS, domainsForTrack, FULL_EXAM_QUESTIONS, fullExamQuotas } from './domains.ts'
import {
  EXAM_FACT_SOURCES,
  OFFICIAL_EXAM_FACTS,
  domainWeightTotal,
  examBreakdownRows,
  examFactsForTrack,
  isAllowedExamFactUrl,
  sourcesForTrack,
} from './examFacts.ts'

test('CLF and AIF domain weights each total 100', () => {
  assert.equal(domainWeightTotal('clf'), 100)
  assert.equal(domainWeightTotal('aif'), 100)
  assert.deepEqual(
    domainsForTrack('clf').map((domain) => domain.weight),
    [24, 30, 34, 12],
  )
  assert.deepEqual(
    domainsForTrack('aif').map((domain) => domain.weight),
    [20, 24, 28, 14, 14],
  )
})

test('full-exam quotas map official weights onto 65 practice questions', () => {
  for (const track of CERT_TRACKS) {
    const rows = examBreakdownRows(track.id)
    const quotas = fullExamQuotas(track.id)
    assert.equal(
      rows.reduce((sum, row) => sum + row.practiceCount, 0),
      FULL_EXAM_QUESTIONS,
    )
    assert.deepEqual(
      rows.map((row) => row.practiceCount),
      quotas.map((row) => row.count),
    )
    assert.deepEqual(
      rows.map((row) => row.weight),
      domainsForTrack(track.id).map((domain) => domain.weight),
    )
  }
  assert.deepEqual(
    examBreakdownRows('clf').map((row) => row.practiceCount),
    [16, 19, 22, 8],
  )
  assert.deepEqual(
    examBreakdownRows('aif').map((row) => row.practiceCount),
    [13, 16, 18, 9, 9],
  )
})

test('official exam source URLs stay on docs.aws.amazon.com or aws.amazon.com', () => {
  assert.ok(EXAM_FACT_SOURCES.length >= 5)
  for (const source of EXAM_FACT_SOURCES) {
    assert.equal(isAllowedExamFactUrl(source.url), true, source.url)
    for (const previous of source.previousUrls) {
      assert.equal(isAllowedExamFactUrl(previous), true, previous)
    }
    assert.match(source.lastVerified, /^\d{4}-\d{2}-\d{2}$/)
  }
  assert.equal(
    isAllowedExamFactUrl('https://example.com/clf-c02-exam-guide'),
    false,
  )
  assert.equal(
    isAllowedExamFactUrl(
      'https://aws.amazon.com.example.net/certification/certified-cloud-practitioner/',
    ),
    false,
  )
  assert.equal(
    isAllowedExamFactUrl(
      'http://docs.aws.amazon.com/aws-certification/latest/cloud-practitioner-02/cloud-practitioner-02.html',
    ),
    false,
  )
})

test('published scoring facts match the official exam guides', () => {
  for (const track of CERT_TRACKS) {
    const facts = examFactsForTrack(track.id)
    assert.equal(facts.code, track.code)
    assert.equal(facts.totalQuestions, 65)
    assert.equal(facts.scoredQuestions, 50)
    assert.equal(facts.unscoredQuestions, 15)
    assert.equal(facts.scoredQuestions + facts.unscoredQuestions, facts.totalQuestions)
    assert.equal(facts.scaledScoreMin, 100)
    assert.equal(facts.scaledScoreMax, 1000)
    assert.equal(facts.passingScore, 700)
    assert.equal(facts.durationMinutes, 90)
    assert.equal(OFFICIAL_EXAM_FACTS[track.id].sourceIds.length > 0, true)
    for (const source of sourcesForTrack(track.id)) {
      assert.equal(isAllowedExamFactUrl(source.url), true)
    }
  }
})
