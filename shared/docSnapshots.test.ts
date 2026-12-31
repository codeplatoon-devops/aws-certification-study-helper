import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DOC_SNAPSHOT_TTL_DAYS,
  classifyDocFetch,
  htmlToText,
  markDocMissing,
  rememberMovedUrl,
  snapshotObjectKey,
  sourceIdForUrl,
  sourceUrlsFromNotes,
  type DocSource,
} from './docSnapshots.ts'

const NOTE =
  'Spot-check. Regions contain Availability Zones. Source: https://docs.aws.amazon.com/whitepapers/latest/aws-overview/global-infrastructure.html).'

test('valid notes yield each official source URL once', () => {
  const urls = sourceUrlsFromNotes([NOTE, NOTE])
  assert.deepEqual(urls, [
    'https://docs.aws.amazon.com/whitepapers/latest/aws-overview/global-infrastructure.html',
  ])
})

test('Sources notes yield every listed official URL', () => {
  const urls = sourceUrlsFromNotes([
    'Spot-check. Sources: https://docs.aws.amazon.com/ebs/latest/userguide/what-is-ebs.html and https://docs.aws.amazon.com/efs/latest/ug/whatisefs.html',
  ])
  assert.deepEqual(urls, [
    'https://docs.aws.amazon.com/ebs/latest/userguide/what-is-ebs.html',
    'https://docs.aws.amazon.com/efs/latest/ug/whatisefs.html',
  ])
})

test('source notes drop unofficial URLs and keep a later official cite', () => {
  assert.deepEqual(
    sourceUrlsFromNotes([
      'Source: https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html see also https://example.com/not-aws',
    ]),
    ['https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html'],
  )
  assert.deepEqual(
    sourceUrlsFromNotes([
      'Source: https://example.com/not-aws and https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html',
    ]),
    ['https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html'],
  )
})

test('a redirect replaces the stored URL and keeps the old one', () => {
  const source: DocSource = {
    id: 'docs-aws-amazon-global-infrastructure',
    url: 'https://docs.aws.amazon.com/whitepapers/latest/aws-overview/global-infrastructure.html',
    previousUrls: [],
    status: 'active',
  }
  const fetched = classifyDocFetch(
    source.url,
    200,
    'https://docs.aws.amazon.com/whitepapers/latest/aws-overview/global-infrastructure.html/',
  )
  assert.equal(fetched.kind, 'ok')
  const moved = classifyDocFetch(
    source.url,
    200,
    'https://docs.aws.amazon.com/whitepapers/latest/aws-overview-new/global-infrastructure.html',
  )
  assert.equal(moved.kind, 'redirected')
  if (moved.kind !== 'redirected') return
  const next = rememberMovedUrl(source, moved.url)
  assert.equal(next.url, moved.url)
  assert.deepEqual(next.previousUrls, [source.url])
  assert.equal(next.id, source.id)
  assert.equal(markDocMissing(source, 404).status, 'missing')
})

test('snapshot keys stay under the expiring prefix', () => {
  const key = snapshotObjectKey(
    sourceIdForUrl(
      'https://docs.aws.amazon.com/whitepapers/latest/aws-overview/global-infrastructure.html',
    ),
    '2026-12-13',
  )
  assert.match(key, /^doc-snapshots\/2026-12-13\/.+\.txt$/)
  assert.equal(DOC_SNAPSHOT_TTL_DAYS, 21)
})

test('html becomes plain text with the title first', () => {
  const text = htmlToText(
    '<html><head><title>Global infrastructure</title><style>a{}</style></head><body><script>nope</script><p>Regions contain Availability Zones.</p></body></html>',
  )
  assert.match(text, /^Global infrastructure/)
  assert.match(text, /Regions contain Availability Zones/)
  assert.equal(text.includes('nope'), false)
})
