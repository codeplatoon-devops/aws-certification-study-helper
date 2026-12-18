import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { findDomain } from '../../shared/domains.ts'
import {
  flashcardAttemptLabel,
  flashcardMaterialLabel,
  topicHintFromDomain,
  usableMaterialsForFlashcards,
} from './flashcardGenerate.ts'

describe('topicHintFromDomain', () => {
  it('formats CLF and AIF domain hints without the Practice weight blurb', () => {
    const clf = findDomain('clf', 2)!
    assert.equal(
      topicHintFromDomain(clf),
      'CLF-C02 Domain 2: Security and Compliance',
    )
    const aif = findDomain('aif', 1)!
    assert.equal(
      topicHintFromDomain(aif),
      'AIF-C01 Domain 1: Fundamentals of AI and ML',
    )
  })
})

describe('usableMaterialsForFlashcards', () => {
  it('keeps only ready rows with extracted text and tags personal vs class', () => {
    const rows = usableMaterialsForFlashcards(
      [
        {
          id: 'p1',
          filename: 'notes.pdf',
          extractedText: 'hello',
          extractStatus: 'ready',
          s3Key: 'private/materials/u/notes.pdf',
        },
        {
          id: 'p2',
          filename: 'empty.pdf',
          extractedText: '  ',
          extractStatus: 'ready',
          s3Key: 'private/materials/u/empty.pdf',
        },
        {
          id: 'p3',
          filename: 'pending.pdf',
          extractedText: 'leftover',
          extractStatus: 'pending',
          s3Key: 'private/materials/u/pending.pdf',
        },
        {
          id: 'p4',
          filename: 'failed.pdf',
          extractedText: 'partial',
          extractStatus: 'failed',
          s3Key: 'private/materials/u/failed.pdf',
        },
      ],
      [
        {
          id: 'c1',
          filename: 'shared.pdf',
          extractedText: 'class text',
          extractStatus: 'ready',
          s3Key: 'class-library/u/shared.pdf',
        },
      ],
    )
    assert.equal(rows.length, 2)
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]))
    assert.equal(byId.p1?.source, 'personal')
    assert.equal(byId.c1?.source, 'class')
    assert.equal(byId.p3, undefined)
    assert.equal(byId.p4, undefined)
    assert.equal(flashcardMaterialLabel(byId.p1!), 'notes.pdf (personal)')
    assert.equal(flashcardMaterialLabel(byId.c1!), 'shared.pdf (class library)')
  })

  it('lets class library win on duplicate filenames', () => {
    const rows = usableMaterialsForFlashcards(
      [
        {
          id: 'p1',
          filename: 'guide.pdf',
          extractedText: 'personal copy',
          extractStatus: 'ready',
          s3Key: 'private/materials/u/guide.pdf',
        },
      ],
      [
        {
          id: 'c1',
          filename: 'guide.pdf',
          extractedText: 'class copy',
          extractStatus: 'ready',
          s3Key: 'class-library/u/guide.pdf',
        },
      ],
    )
    assert.equal(rows.length, 1)
    assert.equal(rows[0].id, 'c1')
    assert.equal(rows[0].source, 'class')
    assert.equal(rows[0].extractedText, 'class copy')
  })
})

describe('flashcardAttemptLabel', () => {
  it('includes date, truncated scope, score, and question count', () => {
    const label = flashcardAttemptLabel(
      {
        completedAt: '2026-12-17T18:00:00.000Z',
        scope:
          'CLF-C02 Domain 2: Security and Compliance (30% of scored content). Shared responsibility.',
        scorePercent: 72.4,
        questionCount: 15,
      },
      { locale: 'en-US', timeZone: 'UTC' },
    )
    assert.match(label, /Dec 17/)
    assert.match(label, /CLF-C02 Domain 2/)
    assert.match(label, /72%/)
    assert.match(label, /15 questions/)
    assert.ok(label.includes('·'))
  })

  it('handles missing fields without throwing', () => {
    const label = flashcardAttemptLabel({})
    assert.match(label, /Unknown date/)
    assert.match(label, /Practice/)
  })
})
