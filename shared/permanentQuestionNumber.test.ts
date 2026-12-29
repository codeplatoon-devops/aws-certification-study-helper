import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import {
  formatPermanentQuestionLabel,
  parsePermanentQuestionLabel,
} from './permanentQuestionNumber.ts'
import {
  emptyRegistry,
  validatePermanentNumberRegistry,
} from './permanentNumberRegistry.ts'

describe('permanentQuestionNumber', () => {
  test('format and parse round-trip', () => {
    assert.equal(formatPermanentQuestionLabel('clf', 1), 'CLF-0001')
    assert.equal(formatPermanentQuestionLabel('aif', 42), 'AIF-0042')
    assert.deepEqual(parsePermanentQuestionLabel('CLF-0001'), {
      cert: 'clf',
      permanentNumber: 1,
    })
    assert.equal(parsePermanentQuestionLabel('bad'), null)
  })

  test('registry uniqueness validation', () => {
    const registry = emptyRegistry()
    registry.tracks.clf.byBankId = {
      'clf:a.csv:1': 1,
      'clf:a.csv:2': 1,
    }
    registry.tracks.clf.nextNumber = 2
    const issues = validatePermanentNumberRegistry(registry)
    assert.ok(issues.some((item) => item.reason.includes('duplicate')))
  })
})