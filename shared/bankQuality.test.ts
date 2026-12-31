import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  csvMatchKey,
  indexCsvQualityItems,
  inventedDocUrl,
  manifestQualityIssues,
  matchManifestCsvItem,
  qualityReportRow,
  recommendNeedsEdit,
  stemKeyChecksRan,
  structuralQualityIssues,
} from './bankQuality.ts'

const item = {
  id: 'clf:file:1',
  stem: 'Which service stores objects?',
  options: ['Amazon S3', 'Amazon EC2', 'Amazon VPC', 'AWS IAM'],
  correctIndexes: [0],
  sourceUrl:
    'https://docs.aws.amazon.com/AmazonS3/latest/userguide/Welcome.html',
}

test('structuralQualityIssues flags a broken key and a made-up cite', () => {
  assert.deepEqual(structuralQualityIssues(item), [])
  assert.equal(
    structuralQualityIssues({ ...item, correctIndexes: [9] })[0]?.reason,
    'answer key is out of range',
  )
  assert.equal(inventedDocUrl('https://example.com/s3'), true)
  assert.equal(inventedDocUrl(item.sourceUrl), false)
})

test('recommendNeedsEdit requires two distinct model rejections', () => {
  assert.equal(
    recommendNeedsEdit([{ model: 'nova-micro', ok: false }]),
    false,
  )
  assert.equal(
    recommendNeedsEdit([
      { model: 'nova-micro', ok: false },
      { model: 'nova-pro', ok: false },
    ]),
    true,
  )
  assert.equal(
    recommendNeedsEdit([
      { model: 'nova-micro', ok: false },
      { model: 'nova-micro', ok: false },
    ]),
    false,
  )
})

test('manifestQualityIssues flags a valid row with no official cite', () => {
  assert.equal(
    manifestQualityIssues({
      id: 'clf:file:1',
      status: 'valid',
      notes: 'Looks fine.',
    })[0]?.reason,
    'valid item has no official Source cite',
  )
  assert.deepEqual(
    manifestQualityIssues({
      id: 'clf:file:1',
      status: 'valid',
      notes:
        'Spot-check. Source: https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html',
    }),
    [],
  )
  assert.deepEqual(
    manifestQualityIssues({
      id: 'clf:file:2',
      status: 'needs_edit',
      notes: 'Looks fine.',
    }),
    [],
  )
})

test('matchManifestCsvItem uses cert, file, and question number', () => {
  const csvItem = {
    ...item,
    id: 'clf:chunked_ccp_questions_01.csv:1',
    cert: 'clf',
    file: 'chunked_ccp_questions_01.csv',
    questionNumber: 1,
  }
  const index = indexCsvQualityItems([csvItem])
  assert.equal(
    matchManifestCsvItem(
      {
        id: 'clf:chunked_ccp_questions_01.csv:1',
        cert: 'clf',
        file: 'chunked_ccp_questions_01.csv',
        question_number: 1,
      },
      index,
    )?.stem,
    item.stem,
  )
  assert.equal(
    matchManifestCsvItem(
      {
        id: 'clf:missing.csv:1',
        cert: 'clf',
        file: 'missing.csv',
        question_number: 1,
      },
      index,
    ),
    null,
  )
  const stale = {
    ...item,
    id: 'aif:aip.csv:3',
    stem: 'Old SageMaker Model Registry stem',
    cert: 'aif',
    file: 'aip.csv',
    questionNumber: 3,
  }
  const patched = {
    ...item,
    id: 'aif:aip.csv:3',
    stem: 'Patched SageMaker AI Model Registry stem',
    cert: 'aif',
    file: 'aif-currency-patches-2026.csv',
    questionNumber: 3,
  }
  assert.equal(
    matchManifestCsvItem(
      {
        id: 'aif:aip.csv:3',
        cert: 'aif',
        file: 'aip.csv',
        question_number: 3,
        ingestFile: 'aif-currency-patches-2026.csv',
      },
      indexCsvQualityItems([patched, stale]),
    )?.stem,
    'Patched SageMaker AI Model Registry stem',
  )
  assert.equal(csvMatchKey('aif', 'aip.csv', 3), 'aif:aip.csv:3')
  assert.equal(stemKeyChecksRan({ csvFilesFound: 0, csvMatched: 0 }), false)
  assert.equal(stemKeyChecksRan({ csvFilesFound: 2, csvMatched: 0 }), false)
  assert.equal(stemKeyChecksRan({ csvFilesFound: 2, csvMatched: 4 }), true)
})

test('qualityReportRow keeps staff in charge of status', () => {
  const row = qualityReportRow(item, [
    { model: 'nova-micro', ok: false, reason: 'key looks stale' },
    { model: 'nova-pro', ok: true },
  ])
  assert.equal(row.recommendNeedsEdit, false)
  assert.match(row.reasons.join(' '), /nova-micro/)
})
