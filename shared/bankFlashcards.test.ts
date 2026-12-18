import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  BANK_FLASHCARD_MAX,
  BANK_FLASHCARD_MIN,
  bankItemToFlashcardDraft,
  clampBankFlashcardCount,
  draftsFromBankItems,
  draftsFromGradedBankQuestions,
  isFlashcardEligibleBankItem,
  isVerifiedBankAttemptPayload,
  pickBankFlashcardItems,
  pickValidBankItemsForFlashcards,
} from './bankFlashcards.ts'
import type { StoredBankItem } from './bankReview.ts'

function item(overrides: Partial<StoredBankItem> = {}): StoredBankItem {
  return {
    id: 'q1',
    cert: 'clf',
    stem: 'Which service stores objects?',
    options: ['Amazon S3', 'Amazon EC2', 'Amazon VPC', 'AWS IAM'],
    correctIndexes: [0],
    multiSelect: false,
    explanations: ['S3 is object storage.'],
    tags: ['storage'],
    domainNumber: 3,
    status: 'valid',
    ...overrides,
  }
}

describe('clampBankFlashcardCount', () => {
  it('clamps to the allowed range', () => {
    assert.equal(clampBankFlashcardCount(1), BANK_FLASHCARD_MIN)
    assert.equal(clampBankFlashcardCount(100), BANK_FLASHCARD_MAX)
    assert.equal(clampBankFlashcardCount(8), 8)
  })
})

describe('isFlashcardEligibleBankItem', () => {
  it('accepts only valid items with a key', () => {
    assert.equal(isFlashcardEligibleBankItem(item()), true)
    assert.equal(isFlashcardEligibleBankItem(item({ status: 'needs_edit' })), false)
    assert.equal(isFlashcardEligibleBankItem(item({ status: 'pending_review' })), false)
    assert.equal(isFlashcardEligibleBankItem(item({ status: 'retire' })), false)
    assert.equal(
      isFlashcardEligibleBankItem(item({ correctIndexes: [], options: ['A', 'B'] })),
      false,
    )
  })
})

describe('bankItemToFlashcardDraft', () => {
  it('maps stem to front and correct text plus explanation to back', () => {
    const draft = bankItemToFlashcardDraft(item())
    assert.ok(draft)
    assert.equal(draft!.front, 'Which service stores objects?')
    assert.match(draft!.back, /Amazon S3/)
    assert.match(draft!.back, /S3 is object storage/)
    assert.equal(draft!.sourceId, 'q1')
    assert.match(draft!.topic, /Domain 3/)
  })

  it('rejects non-valid items', () => {
    assert.equal(bankItemToFlashcardDraft(item({ status: 'needs_edit' })), null)
  })

  it('joins multi-select answers', () => {
    const draft = bankItemToFlashcardDraft(
      item({
        correctIndexes: [0, 2],
        multiSelect: true,
        explanations: [],
      }),
    )
    assert.ok(draft)
    assert.equal(draft!.back, 'Amazon S3; Amazon VPC')
  })
})

describe('pickValidBankItemsForFlashcards', () => {
  it('filters by cert, domain, and valid status only', () => {
    const pool = [
      item({ id: 'a', domainNumber: 1 }),
      item({ id: 'b', domainNumber: 2 }),
      item({ id: 'c', domainNumber: 2, status: 'needs_edit' }),
      item({ id: 'd', cert: 'aif', domainNumber: 2 }),
      item({ id: 'e', domainNumber: 2 }),
    ]
    const picked = pickValidBankItemsForFlashcards(pool, {
      cert: 'clf',
      domainNumber: 2,
      count: 10,
      random: () => 0,
    })
    assert.deepEqual(
      picked.map((row) => row.id).sort(),
      ['b', 'e'],
    )
  })
})

describe('draftsFromBankItems', () => {
  it('skips ineligible rows', () => {
    const drafts = draftsFromBankItems(
      [item({ id: 'ok' }), item({ id: 'bad', status: 'retire' })],
      'Custom topic',
    )
    assert.equal(drafts.length, 1)
    assert.equal(drafts[0].sourceId, 'ok')
    assert.equal(drafts[0].topic, 'Custom topic')
  })
})

describe('isVerifiedBankAttemptPayload', () => {
  it('accepts only verified-bank attempts', () => {
    assert.equal(isVerifiedBankAttemptPayload({ retrieval: 'bank' }), true)
    assert.equal(isVerifiedBankAttemptPayload({ questionSource: 'bank' }), true)
    assert.equal(isVerifiedBankAttemptPayload({ retrieval: 'semantic' }), false)
    assert.equal(isVerifiedBankAttemptPayload({ questionSource: 'generate' }), false)
    assert.equal(isVerifiedBankAttemptPayload({}), false)
  })
})

describe('draftsFromGradedBankQuestions', () => {
  it('builds cards from the graded stem, key, and explanation only', () => {
    const drafts = draftsFromGradedBankQuestions(
      [
        {
          id: 'clf:1',
          stem: 'Which service stores objects?',
          options: ['Amazon S3', 'Amazon EC2'],
          correctAnswers: ['Amazon S3'],
          explanation: 'S3 is object storage.',
          domainNumber: 3,
        },
        {
          id: 'clf:2',
          stem: 'Missing key',
          options: ['A', 'B'],
        },
      ],
      { topicHint: 'CLF storage' },
    )
    assert.equal(drafts.length, 1)
    assert.equal(drafts[0].front, 'Which service stores objects?')
    assert.equal(drafts[0].back, 'Amazon S3\n\nS3 is object storage.')
    assert.equal(drafts[0].sourceId, 'clf:1')
    assert.equal(drafts[0].topic, 'CLF storage')
    assert.equal(drafts[0].back.includes('Amazon EC2'), false)
  })

  it('keeps only missed bank items when asked', () => {
    const questions = [
      {
        id: 'hit',
        stem: 'Correct one',
        options: ['Yes', 'No'],
        correctIndex: 0,
        correctAnswers: ['Yes'],
      },
      {
        id: 'miss',
        stem: 'Missed one',
        options: ['Yes', 'No'],
        correctIndex: 0,
        correctAnswers: ['Yes'],
        explanation: 'Yes is correct.',
      },
    ]
    const drafts = draftsFromGradedBankQuestions(questions, {
      missesOnly: true,
      answers: { hit: 'Yes', miss: 'No' },
    })
    assert.deepEqual(
      drafts.map((card) => card.sourceId),
      ['miss'],
    )
  })
})

describe('pickBankFlashcardItems', () => {
  const untagged = [1, 2, 3].map((n) =>
    item({ id: `u${n}`, domainNumber: null, tags: [] }),
  )

  it('falls back to the whole track when no item has the requested domain', () => {
    const out = pickBankFlashcardItems(untagged, {
      cert: 'clf',
      count: 3,
      domainNumber: 1,
      random: () => 0,
    })
    assert.equal(out.domainApplied, false)
    assert.equal(out.items.length, 3)
  })

  it('keeps the domain filter when items carry that domain', () => {
    const pool = [
      item({ id: 'a', domainNumber: 2 }),
      item({ id: 'b', domainNumber: 3 }),
    ]
    const out = pickBankFlashcardItems(pool, {
      cert: 'clf',
      count: 5,
      domainNumber: 2,
      random: () => 0,
    })
    assert.equal(out.domainApplied, true)
    assert.deepEqual(out.items.map((row) => row.id), ['a'])
  })

  it('does not report a domain when none was requested', () => {
    const out = pickBankFlashcardItems(untagged, {
      cert: 'clf',
      count: 2,
      random: () => 0,
    })
    assert.equal(out.domainApplied, false)
    assert.equal(out.items.length, 2)
  })

  it('never returns non-valid items on fallback', () => {
    const out = pickBankFlashcardItems(
      [item({ id: 'x', status: 'needs_edit', domainNumber: null })],
      { cert: 'clf', count: 3, domainNumber: 1, random: () => 0 },
    )
    assert.equal(out.items.length, 0)
  })
})
