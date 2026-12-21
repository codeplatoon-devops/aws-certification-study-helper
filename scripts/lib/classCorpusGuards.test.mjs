import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import {
  assertClassCorpusReady,
  chapterBundleFilesToDelete,
  expectedSnapshotFileNames,
  retainListedManifestRows,
  selectCompleteSnapshotPrefix,
  snapshotPrefixIsComplete,
} from './classCorpusGuards.mjs'

test('retainListedManifestRows drops removed or excluded sources', () => {
  const existing = new Map([
    ['week05/old.md', { source: 'week05/old.md', tier: 'F' }],
    ['week06/keep.md', { source: 'week06/keep.md', tier: 'F' }],
    ['official-docs/iam.txt', { source: 'official-docs/iam.txt', tier: 'F' }],
  ])
  const kept = retainListedManifestRows({
    existing,
    processedSources: new Set(['official-docs/iam.txt']),
    listedSources: new Set(['official-docs/iam.txt', 'week06/keep.md']),
  })
  assert.deepEqual(
    kept.map((row) => row.source),
    ['week06/keep.md'],
  )
})

test('chapterBundleFilesToDelete removes numbered and extras chapter files', () => {
  assert.deepEqual(
    chapterBundleFilesToDelete([
      'chapter-00-notes.md',
      'chapter-05.md',
      'chapter-12.md',
      'readme.md',
    ]),
    ['chapter-00-notes.md', 'chapter-05.md', 'chapter-12.md'],
  )
})

test('selectCompleteSnapshotPrefix skips a newer partial folder', () => {
  const expected = expectedSnapshotFileNames([
    { id: 'iam', status: 'active' },
    { id: 's3', status: 'active' },
    { id: 'old', status: 'missing' },
  ])
  assert.deepEqual(expected, ['iam.txt', 's3.txt'])
  assert.equal(snapshotPrefixIsComplete(['iam.txt'], expected), false)
  assert.equal(snapshotPrefixIsComplete([], expected), false)
  const filesByPrefix = new Map([
    ['doc-snapshots/2026-12-20/', ['iam.txt', 's3.txt']],
    ['doc-snapshots/2026-12-21/', ['iam.txt']],
  ])
  assert.equal(
    selectCompleteSnapshotPrefix(
      ['doc-snapshots/2026-12-20/', 'doc-snapshots/2026-12-21/'],
      filesByPrefix,
      expected,
    ),
    'doc-snapshots/2026-12-20/',
  )
})

test('assertClassCorpusReady refuses a partial study-materials tree', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'class-corpus-'))
  await fs.writeFile(path.join(dir, 'official-knowledge.md'), 'partial\n')
  await assert.rejects(() => assertClassCorpusReady(dir), /assemble:corpus/)
  await fs.writeFile(
    path.join(dir, 'corpus-manifest.json'),
    `${JSON.stringify({ assembledAt: '2026-12-21T18:03:14.848Z' })}\n`,
  )
  await assertClassCorpusReady(dir)
})
