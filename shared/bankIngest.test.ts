import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  bankItemId,
  domainNumberFromBankRow,
  EXISTING_BANK_PROJECTION,
  certFromCollectDirectory,
  inferCertFromPath,
  isAmbiguousReviewedRow,
  isRetiredRow,
  loadManifestIngestMaps,
  manifestStatusForIngest,
  mergeUpsertItem,
  parseBankId,
  rowToSeedItem,
} from './bankIngest.ts'
import { bankSourceHash } from './bankSourceHash.ts'
import { emptyRegistry } from './permanentNumberRegistry.ts'

function registryWith(...entries: Array<[string, number]>) {
  const registry = emptyRegistry()
  for (const [bankId, permanentNumber] of entries) {
    const cert = bankId.startsWith('aif:') ? 'aif' : 'clf'
    registry.tracks[cert].byBankId[bankId] = permanentNumber
    registry.tracks[cert].nextNumber = Math.max(
      registry.tracks[cert].nextNumber,
      permanentNumber + 1,
    )
  }
  return registry
}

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
  })

  test('inferCertFromPath uses folder and file prefix', () => {
    assert.equal(inferCertFromPath('/repo/question-banks/incoming/aif', 'x.csv'), 'aif')
    assert.equal(inferCertFromPath('/repo/question-banks/incoming', 'aif-pack.csv'), 'aif')
  })

  test('certFromCollectDirectory matches upstream dirs without trailing slash', () => {
    assert.equal(
      certFromCollectDirectory('/repo/question-banks/upstream/aif'),
      'aif',
    )
    assert.equal(
      certFromCollectDirectory('/repo/question-banks/upstream/clf'),
      'clf',
    )
    assert.equal(
      inferCertFromPath('/repo/question-banks/upstream/aif/aip.csv', 'aip.csv'),
      'aif',
    )
  })

  test('rowToSeedItem respects bank_id when ingestFile authorizes manifest status', () => {
    const maps = loadManifestIngestMaps({
      items: [
        {
          id: 'aif:aip.csv:3',
          status: 'valid',
          file: 'aip.csv',
          ingestFile: 'patches.csv',
          notes: 'patched',
        },
      ],
    })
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
      defaultStatus: 'pending_review',
      manifest: maps,
      permanentRegistry: registryWith(['aif:aip.csv:3', 99]),
    })
    assert.equal(result.ok, true)
    if (!result.ok) return
    assert.equal(result.item.id, 'aif:aip.csv:3')
    assert.equal(result.item.status, 'valid')
    assert.equal(result.item.notes, 'patched')
  })

  test('bank_id does not inherit valid status without ingestFile authorization', () => {
    const maps = loadManifestIngestMaps({
      items: [{ id: 'aif:aip.csv:3', status: 'valid', file: 'aip.csv' }],
    })
    const row = {
      question_number: '1',
      question: 'Hijack?',
      correct_choices: '["A."]',
      incorrect_choices: '["B.", "C.", "D."]',
      metadata: '{}',
      explanations: '[]',
      tags: '[]',
      cert: 'aif',
      bank_id: 'aif:aip.csv:3',
    }
    const result = rowToSeedItem(row, {
      cert: 'aif',
      sourceFile: 'evil.csv',
      sourceRepo: 'https://example.com',
      sourceCommit: 'abc',
      defaultStatus: 'pending_review',
      manifest: maps,
      permanentRegistry: registryWith(['aif:aip.csv:3', 99]),
    })
    assert.equal(result.ok, false)
  })

  test('manifestStatusForIngest matches file on natural ids', () => {
    const maps = loadManifestIngestMaps({
      items: [
        {
          id: 'aif:pack.csv:1',
          status: 'valid',
          file: 'pack.csv',
        },
      ],
    })
    assert.equal(
      manifestStatusForIngest({
        cert: 'aif',
        incomingFile: 'pack.csv',
        incomingQuestionNumber: 1,
        resolvedId: 'aif:pack.csv:1',
        usedBankId: false,
        maps,
      }),
      'valid',
    )
  })

  test('rowToSeedItem rejects cert-only bank_id override when manifest is in use', () => {
    const maps = loadManifestIngestMaps({
      items: [{ id: 'aif:aip.csv:3', status: 'valid', file: 'aip.csv' }],
    })
    const result = rowToSeedItem(
      {
        question_number: '3',
        question: 'Cross-cert hijack?',
        correct_choices: '["A."]',
        incorrect_choices: '["B.", "C.", "D."]',
        metadata: '{}',
        explanations: '[]',
        tags: '[]',
        cert: 'aif',
        bank_id: 'clf:evil.csv:3',
      },
      {
        cert: 'aif',
        sourceFile: 'evil.csv',
        sourceRepo: 'r',
        sourceCommit: 'c',
        defaultStatus: 'pending_review',
        manifest: maps,
        permanentRegistry: registryWith(['clf:evil.csv:3', 1], ['aif:aip.csv:3', 99]),
      },
    )
    assert.equal(result.ok, false)
  })

  test('rowToSeedItem rejects unauthorized bank_id override when manifest is in use', () => {
    const maps = loadManifestIngestMaps({
      items: [
        {
          id: 'aif:aip.csv:3',
          status: 'valid',
          file: 'aip.csv',
          ingestFile: 'patches.csv',
        },
      ],
    })
    const result = rowToSeedItem(
      {
        question_number: '1',
        question: 'Hijack?',
        correct_choices: '["A."]',
        incorrect_choices: '["B.", "C.", "D."]',
        metadata: '{}',
        explanations: '[]',
        tags: '[]',
        cert: 'aif',
        bank_id: 'aif:aip.csv:3',
      },
      {
        cert: 'aif',
        sourceFile: 'evil.csv',
        sourceRepo: 'r',
        sourceCommit: 'c',
        defaultStatus: 'pending_review',
        manifest: maps,
        permanentRegistry: registryWith(['aif:aip.csv:3', 99]),
      },
    )
    assert.equal(result.ok, false)
  })

  test('rowToSeedItem does not allocate when validation fails', () => {
    const registry = registryWith(['aif:patches.csv:1', 1])
    const before = registry.tracks.aif.nextNumber
    const mutations: number[] = []
    const result = rowToSeedItem(
      {
        question_number: '2',
        question: 'Stem?',
        correct_choices: '["A."]',
        incorrect_choices: '["B.", "C.", "D."]',
        metadata: '{}',
        explanations: '[]',
        tags: '[]',
        cert: 'aif',
        permanent_number: '1',
      },
      {
        cert: 'aif',
        sourceFile: 'patches.csv',
        sourceRepo: 'r',
        sourceCommit: 'c',
        defaultStatus: 'pending_review',
        permanentRegistry: registry,
        allocateMissingPermanent: true,
        onRegistryMutated: () => mutations.push(1),
      },
    )
    assert.equal(result.ok, false)
    assert.equal(mutations.length, 0)
    assert.equal(registry.tracks.aif.nextNumber, before)
    assert.equal(registry.tracks.aif.byBankId['aif:patches.csv:2'], undefined)
  })

  test('rowToSeedItem rejects CSV permanent_number that disagrees with registry', () => {
    const result = rowToSeedItem(
      {
        question_number: '1',
        question: 'Stem?',
        correct_choices: '["A."]',
        incorrect_choices: '["B.", "C.", "D."]',
        metadata: '{}',
        explanations: '[]',
        tags: '[]',
        cert: 'aif',
        permanent_number: '99',
      },
      {
        cert: 'aif',
        sourceFile: 'patches.csv',
        sourceRepo: 'r',
        sourceCommit: 'c',
        defaultStatus: 'pending_review',
        permanentRegistry: registryWith(['aif:patches.csv:1', 1]),
        allocateMissingPermanent: false,
      },
    )
    assert.equal(result.ok, false)
    if (result.ok) return
    assert.match(result.reason, /disagrees with registry/)
  })

  test('rowToSeedItem rejects malformed bank_id', () => {
    const result = rowToSeedItem(
      {
        question_number: '1',
        question: 'Stem?',
        correct_choices: '["A."]',
        incorrect_choices: '["B.", "C.", "D."]',
        metadata: '{}',
        explanations: '[]',
        tags: '[]',
        cert: 'aif',
        bank_id: 'not-a-bank-id',
      },
      {
        cert: 'aif',
        sourceFile: 'patches.csv',
        sourceRepo: 'r',
        sourceCommit: 'c',
        defaultStatus: 'pending_review',
        permanentRegistry: registryWith(['aif:pack.csv:1', 1]),
      },
    )
    assert.equal(result.ok, false)
  })

  test('mergeUpsertItem preserves existing permanentNumber on upsert', () => {
    const incoming = {
      id: 'aif:a.csv:1',
      cert: 'aif' as const,
      sourceFile: 'a.csv',
      questionNumber: 1,
      permanentNumber: 50,
      stem: 'Stem',
      optionsJson: '[]',
      correctIndexesJson: '[0]',
      multiSelect: false,
      explanationsJson: '[]',
      tagsJson: '[]',
      status: 'valid' as const,
      domainNumber: null,
      sourceRepo: 'r',
      sourceCommit: 'c',
    }
    const merged = mergeUpsertItem(
      incoming,
      { id: 'aif:a.csv:1', status: 'valid', permanentNumber: 42 },
      'upsert',
    )
    assert.equal(merged.permanentNumber, 42)
  })

  test('mergeUpsertItem keeps reviewer metadata and sourceUrl for valid rows', () => {
    const incoming = {
      id: 'aif:a.csv:1',
      cert: 'aif' as const,
      sourceFile: 'a.csv',
      questionNumber: 1,
      permanentNumber: 1,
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
      notes: 'from manifest',
    }
    const merged = mergeUpsertItem(
      incoming,
      {
        id: 'aif:a.csv:1',
        status: 'valid',
        stem: 'New stem',
        optionsJson: '[]',
        correctIndexesJson: '[0]',
        explanationsJson: '["x"]',
        reviewedBy: 'ta@school.edu',
        currencyValidatedAt: '2026-01-01T00:00:00.000Z',
        sourceUrl: 'https://docs.aws.amazon.com/',
        createdAt: '2025-01-01T00:00:00.000Z',
        notes: 'Source: https://docs.aws.amazon.com/',
      },
      'upsert',
    )
    assert.equal(merged.reviewedBy, 'ta@school.edu')
    assert.equal(merged.sourceUrl, 'https://docs.aws.amazon.com/')
    assert.equal(merged.createdAt, '2025-01-01T00:00:00.000Z')
    assert.equal(merged.notes, 'from manifest')
  })

  test('mergeUpsertItem drops currency when question content changes', () => {
    const incoming = {
      id: 'aif:a.csv:1',
      cert: 'aif' as const,
      sourceFile: 'a.csv',
      questionNumber: 1,
      permanentNumber: 1,
      stem: 'New stem',
      optionsJson: '["A."]',
      correctIndexesJson: '[0]',
      multiSelect: false,
      explanationsJson: '["x"]',
      tagsJson: '[]',
      status: 'valid' as const,
      domainNumber: 2,
      sourceRepo: 'r',
      sourceCommit: 'c',
    }
    const merged = mergeUpsertItem(
      incoming,
      {
        id: 'aif:a.csv:1',
        status: 'valid',
        stem: 'Old stem',
        optionsJson: '["A."]',
        correctIndexesJson: '[0]',
        explanationsJson: '[]',
        sourceUrl: 'https://docs.aws.amazon.com/',
        currencyValidatedAt: '2026-01-01T00:00:00.000Z',
        reviewedBy: 'ta',
      },
      'upsert',
    )
    assert.equal(merged.sourceUrl, undefined)
    assert.equal(merged.currencyValidatedAt, undefined)
    assert.equal(merged.reviewedBy, undefined)
    assert.equal(merged.stem, 'New stem')
  })

  test('mergeUpsertItem never downgrades valid to pending_review on upsert', () => {
    const incoming = {
      id: 'aif:a.csv:1',
      cert: 'aif' as const,
      sourceFile: 'a.csv',
      questionNumber: 1,
      permanentNumber: 1,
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
      { ...incoming, allowExistingValidPreserve: true },
      { id: 'aif:a.csv:1', status: 'valid' },
      'upsert',
    )
    assert.equal(merged.status, 'valid')
  })

  test('mergeUpsertItem does not preserve valid when allowExistingValidPreserve is false', () => {
    const incoming = {
      id: 'aif:aip.csv:3',
      cert: 'aif' as const,
      sourceFile: 'evil.csv',
      questionNumber: 1,
      permanentNumber: 1,
      stem: 'Hijack',
      optionsJson: '[]',
      correctIndexesJson: '[0]',
      multiSelect: false,
      explanationsJson: '[]',
      tagsJson: '[]',
      status: 'pending_review' as const,
      domainNumber: null,
      sourceRepo: 'r',
      sourceCommit: 'c',
      allowExistingValidPreserve: false,
    }
    const merged = mergeUpsertItem(
      incoming,
      { id: 'aif:aip.csv:3', status: 'valid' },
      'upsert',
    )
    assert.equal(merged.status, 'pending_review')
  })

  test('mergeUpsertItem preserves existing domainNumber when incoming is null', () => {
    const incoming = {
      id: 'aif:a.csv:1',
      cert: 'aif' as const,
      sourceFile: 'a.csv',
      questionNumber: 1,
      permanentNumber: 1,
      stem: 'Stem',
      optionsJson: '[]',
      correctIndexesJson: '[0]',
      multiSelect: false,
      explanationsJson: '[]',
      tagsJson: '[]',
      status: 'valid' as const,
      domainNumber: null,
      sourceRepo: 'r',
      sourceCommit: 'c',
    }
    const merged = mergeUpsertItem(
      incoming,
      { id: 'aif:a.csv:1', status: 'valid', domainNumber: 3 },
      'upsert',
    )
    assert.equal(merged.domainNumber, 3)
  })

  const reviewed = {
    id: 'aif:a.csv:1',
    cert: 'aif' as const,
    sourceFile: 'a.csv',
    questionNumber: 1,
    permanentNumber: 1,
    stem: 'Stem',
    optionsJson: '["A.","B."]',
    correctIndexesJson: '[0]',
    multiSelect: false,
    explanationsJson: '[]',
    tagsJson: '[]',
    status: 'valid' as const,
    domainNumber: 2,
    sourceRepo: 'r',
    sourceCommit: 'c',
  }
  const signals = {
    currencyQuarantined: true,
    currencyRejectReason: 'key looks stale',
    studentReportCount: 2,
    studentReporterHashes: new Set(['h1', 'h2']),
    missCount: 7,
    attemptCount: 9,
    wrongOptionCountsJson: '{"1":7}',
  }
  const reviewedRow = {
    id: reviewed.id,
    status: 'valid' as const,
    stem: reviewed.stem,
    optionsJson: reviewed.optionsJson,
    correctIndexesJson: reviewed.correctIndexesJson,
    explanationsJson: reviewed.explanationsJson,
    ...signals,
  }

  test('mergeUpsertItem keeps quarantine, reports, and miss stats on upsert', () => {
    const merged = mergeUpsertItem(reviewed, reviewedRow, 'upsert')
    for (const [key, value] of Object.entries(signals)) {
      assert.deepEqual(merged[key as keyof typeof signals], value, key)
    }
  })

  test('mergeUpsertItem keeps review signals when only explanations change', () => {
    const merged = mergeUpsertItem(
      { ...reviewed, explanationsJson: '["clearer"]', status: 'needs_edit' },
      reviewedRow,
      'upsert',
    )
    assert.equal(merged.currencyQuarantined, true)
    assert.equal(merged.studentReportCount, 2)
  })

  test('mergeUpsertItem drops review signals when the question changes or reviews reset', () => {
    const changed = mergeUpsertItem(
      { ...reviewed, correctIndexesJson: '[1]' },
      reviewedRow,
      'upsert',
    )
    const reset = mergeUpsertItem(reviewed, reviewedRow, 'reset-reviews')
    for (const key of Object.keys(signals) as Array<keyof typeof signals>) {
      assert.equal(changed[key], undefined, key)
      assert.equal(reset[key], undefined, key)
    }
  })

  test('mergeUpsertItem never writes an empty reporter set', () => {
    const merged = mergeUpsertItem(
      reviewed,
      { ...reviewedRow, studentReporterHashes: new Set<string>() },
      'upsert',
    )
    assert.equal('studentReporterHashes' in merged, false)
  })

  test('ingest reads every review signal it preserves', () => {
    const projected = EXISTING_BANK_PROJECTION.split(',').map((part) => part.trim())
    for (const key of [
      ...Object.keys(signals),
      'stem',
      'optionsJson',
      'correctIndexesJson',
      'multiSelect',
      'ingestSourceHash',
      'reviewedBy',
    ]) {
      assert.ok(projected.includes(key), key)
    }
  })

  test('mergeUpsertItem keeps a staff repair and its signals while the CSV is unchanged', () => {
    const built = rowToSeedItem(
      {
        question_number: '1',
        question: 'Which AWS service provides a managed ML studio?',
        correct_choices: '["Amazon SageMaker AI."]',
        incorrect_choices: '["AWS Batch.", "Amazon EC2.", "AWS Glue."]',
        metadata: '{}',
        explanations: '[]',
        tags: '[]',
      },
      {
        cert: 'aif',
        sourceFile: 'pack.csv',
        sourceRepo: 'r',
        sourceCommit: 'c',
        defaultStatus: 'valid',
        permanentRegistry: registryWith(['aif:pack.csv:1', 1]),
      },
    )
    assert.ok(built.ok)
    const first = mergeUpsertItem(built.item, undefined, 'upsert')
    const repaired = {
      ...first,
      ...signals,
      domainNumber: 1,
      correctIndexesJson: '[2]',
      reviewedBy: 'ta',
      currencyValidatedAt: '2026-12-01T00:00:00.000Z',
    }
    const again = mergeUpsertItem(built.item, repaired, 'upsert')
    assert.equal(again.correctIndexesJson, '[2]')
    assert.equal(again.currencyQuarantined, true)
    assert.equal(again.attemptCount, 9)
    assert.equal(again.currencyValidatedAt, '2026-12-01T00:00:00.000Z')
    assert.equal(again.ingestSourceHash, first.ingestSourceHash)

    const edited = mergeUpsertItem(
      { ...built.item, correctIndexesJson: '[1]' },
      repaired,
      'upsert',
    )
    assert.equal(edited.correctIndexesJson, '[1]')
    assert.equal(edited.currencyQuarantined, undefined)
  })

  test('mergeUpsertItem ignores JSON formatting when comparing questions', () => {
    const merged = mergeUpsertItem(
      reviewed,
      { ...reviewedRow, optionsJson: '["A.", "B."]' },
      'upsert',
    )
    assert.equal(merged.currencyQuarantined, true)
  })

  test('isAmbiguousReviewedRow holds only legacy reviewed rows that differ', () => {
    const legacy = { ...reviewedRow, reviewedBy: 'ta', correctIndexesJson: '[1]' }
    assert.equal(isAmbiguousReviewedRow(reviewed, legacy), true)
    assert.equal(isAmbiguousReviewedRow(reviewed, { ...reviewedRow, reviewedBy: 'ta' }), false)
    assert.equal(isAmbiguousReviewedRow(reviewed, { ...legacy, reviewedBy: undefined }), false)
    assert.equal(isAmbiguousReviewedRow(reviewed, { ...legacy, stem: 'Other' }), false)
    assert.equal(
      isAmbiguousReviewedRow(reviewed, { ...legacy, ingestSourceHash: bankSourceHash(legacy) }),
      false,
    )
  })

  test('mergeUpsertItem never brings a retired question back', () => {
    const retired = {
      ...reviewedRow,
      status: 'retire' as const,
      reviewedBy: 'ta',
      notes: 'Service shut down',
    }
    for (const status of ['valid', 'pending_review', 'needs_edit'] as const) {
      for (const stem of [reviewed.stem, 'Edited stem']) {
        const merged = mergeUpsertItem(
          { ...reviewed, stem, status, notes: 'from manifest' },
          retired,
          'upsert',
        )
        assert.equal(merged.status, 'retire')
        assert.equal(merged.reviewedBy, 'ta')
        assert.equal(merged.notes, 'Service shut down')
      }
    }
    assert.equal(isRetiredRow(retired), true)
    assert.equal(isRetiredRow(reviewedRow), false)
    assert.equal(isRetiredRow(undefined), false)
    assert.equal(mergeUpsertItem(reviewed, retired, 'reset-reviews').status, 'valid')
  })

  test('mergeUpsertItem keeps needs_edit until the CSV content changes', () => {
    const flagged = {
      ...reviewedRow,
      status: 'needs_edit' as const,
      reviewedBy: 'ta',
      notes: 'Key is ambiguous',
    }
    const same = mergeUpsertItem(
      { ...reviewed, notes: 'from manifest' },
      flagged,
      'upsert',
    )
    assert.equal(same.status, 'needs_edit')
    assert.equal(same.reviewedBy, 'ta')
    assert.equal(same.notes, 'Key is ambiguous')
    assert.equal(
      mergeUpsertItem({ ...reviewed, status: 'pending_review' }, flagged, 'upsert').status,
      'needs_edit',
    )
    assert.equal(
      mergeUpsertItem({ ...reviewed, status: 'retire' }, flagged, 'upsert').status,
      'retire',
    )
    assert.equal(
      mergeUpsertItem({ ...reviewed, correctIndexesJson: '[1]' }, flagged, 'upsert').status,
      'valid',
    )
    assert.equal(
      mergeUpsertItem({ ...reviewed, explanationsJson: '["fixed"]' }, flagged, 'upsert').status,
      'valid',
    )
  })

  test('mergeUpsertItem reset-reviews drops existing metadata', () => {
    const incoming = {
      id: 'aif:a.csv:1',
      cert: 'aif' as const,
      sourceFile: 'a.csv',
      questionNumber: 1,
      permanentNumber: 1,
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
  })
})
