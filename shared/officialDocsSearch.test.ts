import assert from 'node:assert/strict'
import { test } from 'node:test'
import index from './officialDocsIndex.json' with { type: 'json' }
import {
  MAX_LIVE_DOCS,
  MAX_TOTAL_EXCERPT_CHARS,
  excerptFromPageText,
  isAllowedOfficialDocUrl,
  officialDocsIndexSize,
  searchOfficialAwsDocs,
  type OfficialDocsIndexEntry,
} from './officialDocsSearch.ts'

test('allowlist accepts only official AWS https hosts', () => {
  assert.equal(
    isAllowedOfficialDocUrl(
      'https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html',
    ),
    true,
  )
  assert.equal(
    isAllowedOfficialDocUrl('https://aws.amazon.com/compliance/shared-responsibility-model/'),
    true,
  )
  assert.equal(
    isAllowedOfficialDocUrl('https://www.aws.amazon.com/ai/responsible-ai/'),
    true,
  )
  assert.equal(isAllowedOfficialDocUrl('http://docs.aws.amazon.com/vpc/'), false)
  assert.equal(isAllowedOfficialDocUrl('https://examdumps.example/aws'), false)
  assert.equal(isAllowedOfficialDocUrl('https://github.com/aws/aws-cli'), false)
  assert.equal(isAllowedOfficialDocUrl('not-a-url'), false)
})

test('curated index is non-empty and allowlisted', () => {
  assert.ok(officialDocsIndexSize() >= 10)
  const rows = index as OfficialDocsIndexEntry[]
  assert.ok(rows.length >= 10)
  for (const row of rows) {
    assert.ok(row.id?.trim(), 'index entry needs id')
    assert.ok(row.excerpt?.trim(), `excerpt required for ${row.id}`)
    assert.equal(
      isAllowedOfficialDocUrl(row.url),
      true,
      `index URL must be allowlisted: ${row.url}`,
    )
  }
  // Catalog drops any non-allowlisted rows at load — sizes must match when JSON is clean.
  assert.equal(officialDocsIndexSize(), rows.length)
})

test('CloudTrail query returns a short official excerpt with Source URL', async () => {
  const hits = await searchOfficialAwsDocs('What does AWS CloudTrail do?', 3)
  assert.ok(hits.length > 0)
  assert.ok(hits.length <= MAX_LIVE_DOCS)
  assert.match(hits[0].fact, /CloudTrail/i)
  assert.match(hits[0].sourceUrl, /^https:\/\/docs\.aws\.amazon\.com\//)
  assert.ok(isAllowedOfficialDocUrl(hits[0].sourceUrl))
  const total = hits.reduce((sum, h) => sum + h.fact.length, 0)
  assert.ok(total <= MAX_TOTAL_EXCERPT_CHARS)
})

test('unrelated query returns empty results', async () => {
  assert.deepEqual(await searchOfficialAwsDocs('zzzz quantum knitting'), [])
})

test('excludeUrls drops already-injected static catalog pages', async () => {
  const all = await searchOfficialAwsDocs('Explain IAM roles and policies', 3)
  assert.ok(all.length > 0)
  const blocked = all[0].sourceUrl
  const filtered = await searchOfficialAwsDocs('Explain IAM roles and policies', 3, {
    excludeUrls: [blocked],
  })
  assert.equal(
    filtered.some((hit) => hit.sourceUrl === blocked),
    false,
  )
})

test('excerpt shaping keeps a bounded window around the query', () => {
  const page = `${'alpha '.repeat(200)}CloudTrail records API activity across your account. ${'beta '.repeat(200)}`
  const excerpt = excerptFromPageText(page, 'CloudTrail API activity', 120)
  assert.ok(excerpt.length <= 120)
  assert.match(excerpt, /CloudTrail/i)
})

test('injected fetch failure fails soft to curated excerpt', async () => {
  const hits = await searchOfficialAwsDocs('What is Amazon VPC?', 1, {
    fetchHtml: async () => {
      throw new Error('network down')
    },
    timeoutMs: 50,
  })
  assert.equal(hits.length, 1)
  assert.match(hits[0].fact, /VPC|Virtual Private Cloud/i)
  assert.equal(
    hits[0].sourceUrl,
    'https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html',
  )
})

test('injected fetch can replace curated text from allowlisted HTML', async () => {
  const hits = await searchOfficialAwsDocs('What is Amazon GuardDuty?', 1, {
    fetchHtml: async (url) => {
      assert.match(url, /guardduty/i)
      return `<html><head><title>GuardDuty</title></head><body><p>Amazon GuardDuty is a threat detection service that continuously monitors AWS accounts.</p></body></html>`
    },
  })
  assert.equal(hits.length, 1)
  assert.match(hits[0].fact, /threat detection/i)
})

test('offlineOnly ignores fetchHtml', async () => {
  let called = false
  const hits = await searchOfficialAwsDocs('What is AWS Lambda?', 1, {
    offlineOnly: true,
    fetchHtml: async () => {
      called = true
      return '<html><body>should not run</body></html>'
    },
  })
  assert.equal(called, false)
  assert.equal(hits.length, 1)
  assert.match(hits[0].fact, /Lambda/i)
})
