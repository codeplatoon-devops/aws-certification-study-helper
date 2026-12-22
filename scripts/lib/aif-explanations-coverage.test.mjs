import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const manifestPath = path.join(root, 'question-banks/validated/aif/manifest.json')
const explanationsPath = path.join(root, 'question-banks/validated/aif/explanations.json')
const upstreamPath = path.join(root, 'question-banks/upstream/aif/aip.csv')

test('AIF explanations dataset covers all valid manifest ids when upstream is present', () => {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  const valid = (manifest.items ?? []).filter((i) => i.status === 'valid')
  assert.equal(valid.length, manifest.counts?.valid ?? valid.length)

  assert.ok(fs.existsSync(explanationsPath), `missing ${explanationsPath}`)
  const dataset = JSON.parse(fs.readFileSync(explanationsPath, 'utf8'))
  const items = dataset.items ?? dataset

  const upstreamPresent = fs.existsSync(upstreamPath)
  if (!upstreamPresent) {
    assert.ok(
      (dataset.counts?.explained ?? Object.keys(items).length) >= 65,
      'without upstream, expect foxtrot (+ patches) coverage at minimum',
    )
    return
  }

  assert.equal(
    Object.keys(items).length,
    valid.length,
    'every valid manifest id needs an explanations entry when upstream is available',
  )

  for (const entry of valid) {
    const rationale = items[entry.id]
    assert.ok(rationale, `missing explanations for ${entry.id}`)
    assert.ok(
      typeof rationale.whyCorrect === 'string' && rationale.whyCorrect.trim().length > 0,
      `${entry.id} needs non-empty whyCorrect`,
    )
    assert.ok(
      rationale.wrongOptionReasons && typeof rationale.wrongOptionReasons === 'object',
      `${entry.id} needs wrongOptionReasons`,
    )
    const wrongCount = Object.keys(rationale.wrongOptionReasons).length
    assert.ok(wrongCount >= 1, `${entry.id} needs at least one wrong-option rationale`)
    for (const [optionText, reason] of Object.entries(rationale.wrongOptionReasons)) {
      assert.ok(optionText.length > 0, `${entry.id} has empty option key`)
      assert.ok(
        typeof reason === 'string' && reason.trim().length > 0,
        `${entry.id} wrong reason for ${optionText}`,
      )
    }
  }
})