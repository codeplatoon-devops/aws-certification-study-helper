import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  bankItemId,
  domainNumberFromBankRow,
  inferCertFromPath,
  loadManifestStatusMaps,
  mergeUpsertItem,
  parseBankId,
  rowToSeedItem,
} from './bankIngest.ts'

describe('bankIngest', () => {
  test('bankItemId and parseBankId round-trip', () => {
    const id = bankItemId('aif', 'pack.csv', 12)
    assert.equal(id, 'aif:pack.csv:12')
    assert.deepEqual(parseBankId(id), {
      cert: 'aif',
      sourceFile: 'pack.csv',
      questionNumber: 12,
    })
  })

  test('domainNumberFromBankRow reads contributor domain column', () => {
    assert.equal(
      domainNumberFromBankRow('aif', {
        domain: 'AIF Domain 2',
      } as Parameters<typeof domainNumberFromBankRow>[1]),
      2,
    )
    assert.equal(
      domainNumberFromBankRow('aif', {
        domain: 'AIF Domain 3',
        tags: '["bedrock"]',
      } as Parameters<typeof domainNumberFromBankRow>[1]),
      3,
    )
  })

  test('inferCertFromPath uses folder and file prefix', () => {
    assert.equal(inferCertFromPath('/repo/question-banks/incoming/aif', 'x.csv'), 'aif')
    assert.equal(inferCertFromPath('/repo/question-banks/incoming', 'aif-pack.csv'), 'aif')
    assert.equal(inferCertFromPath('/repo/question-banks/incoming', 'clf-pack.csv'), 'clf')
  })

  test('rowToSeedItem respects bank_id for currency patches', () => {
    const row = {
      question_number: '1',
      question: 'Which AWS service provides a managed ML studio?',
      correct_choices: '["Amazon SageMaker AI."]',
      incorrect_choices: '["AWS Batch.", "Amazon EC2.", "AWS Glue."]',
      metadata: '{"source":"patch"}',
      explanations: '["SageMaker AI is the managed ML environment."]',
      tags: '["sagemaker"]',
      cert: 'aif',
      domain: 'AIF Domain 1',
      bank_id: 'aif:aip.csv:3',
    }
    const result = rowToSeedItem(row, {
      cert: 'aif',
      sourceFile: 'patches.csv',
      sourceRepo: 'https://example.com',
      sourceCommit: 'abc',
      defaultStatus: 'valid',
    })
    assert.equal(result.ok, true)
    if (!result.ok) return
    assert.equal(result.item.id, 'aif:aip.csv:3')
    assert.equal(result.item.sourceFile, 'aip.csv')
    assert.equal(result.item.questionNumber, 3)
    assert.equal(result.item.domainNumber, 1)
    assert.equal(result.item.status, 'valid')
  })

  test('manifest status map overrides default pending', () => {
    const maps = loadManifestStatusMaps({
      items: [{ id: 'aif:pack.csv:1', status: 'valid', notes: 'reviewed' }],
    })
    const row = {
      question_number: '1',
      question: 'Stem?',
      correct_choices: '["A."]',
      incorrect_choices: '["B.", "C.", "D."]',
      metadata: '{}',
      explanations: '["Because A."]',
      tags: '[]',
      cert: 'aif',
      domain: 'AIF Domain 2',
    }
    const result = rowToSeedItem(row, {
      cert: 'aif',
      sourceFile: 'pack.csv',
      sourceRepo: 'https://example.com',
      sourceCommit: 'abc',
      defaultStatus: 'pending_review',
      manifestStatus: maps.status,
      manifestNotes: maps.notes,
    })
    assert.equal(result.ok, true)
    if (!result.ok) return
    assert.equal(result.item.status, 'valid')
    assert.equal(result.item.notes, 'reviewed')
  })

  test('mergeUpsertItem keeps reviewer metadata for valid rows', () => {
    const incoming = {
      id: 'aif:a.csv:1',
      cert: 'aif' as const,
      sourceFile: 'a.csv',
      questionNumber: 1,
      stem: 'New stem',
      optionsJson: '[]',
      correctIndexesJson: '[0]',
      multiSelect: false,
      explanationsJson: '["x"]',
      tagsJson: '[]',
      status: 'valid' as const,
      domainNumber: 2,
      sourceRepo: 'r',
      sourceCommit: 'c',
    }
    const merged = mergeUpsertItem(incoming, {
      id: 'aif:a.csv:1',
      status: 'valid',
      reviewedBy: 'ta@school.edu',
      currencyValidatedAt: '2026-01-01T00:00:00.000Z',
    }, 'upsert')
    assert.equal(merged.reviewedBy, 'ta@school.edu')
    assert.equal(merged.currencyValidatedAt, '2026-01-01T00:00:00.000Z')
    assert.equal(merged.stem, 'New stem')
    assert.equal(merged.domainNumber, 2)
  })

  test('mergeUpsertItem reset-reviews drops existing metadata', () => {
    const incoming = {
      id: 'aif:a.csv:1',
      cert: 'aif' as const,
      sourceFile: 'a.csv',
      questionNumber: 1,
      stem: 'Stem',
      optionsJson: '[]',
      correctIndexesJson: '[0]',
      multiSelect: false,
      explanationsJson: '[]',
      tagsJson: '[]',
      status: 'pending_review' as const,
      domainNumber: null,
      sourceRepo: 'r',
      sourceCommit: 'c',
    }
    const merged = mergeUpsertItem(
      incoming,
      { id: 'aif:a.csv:1', status: 'valid', reviewedBy: 'ta' },
      'reset-reviews',
    )
    assert.equal(merged.reviewedBy, undefined)
    assert.equal(merged.status, 'pending_review')
  })
})