import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const here = dirname(fileURLToPath(import.meta.url))

function read(rel: string): string {
  return readFileSync(resolve(here, rel), 'utf8')
}

test('tutor and bank-review timeouts fit the AppSync wait', () => {
  assert.match(read('functions/xai-study/resource.ts'), /timeoutSeconds:\s*30/)
  assert.match(read('functions/bank-review/resource.ts'), /timeoutSeconds:\s*30/)
})

test('Bedrock Converse passes abortSignal to client.send', () => {
  const source = read('functions/xai-study/callChatModel.ts')
  assert.match(source, /abortSignal:\s*signal/)
  assert.equal(source.includes('SDK client does not take AbortSignal'), false)
})

test('AppSync logs errors without verbose student content', () => {
  const source = read('data/resource.ts')
  assert.match(source, /fieldLogLevel:\s*'error'/)
  assert.match(source, /excludeVerboseContent:\s*true/)
  assert.match(source, /retention:\s*'1 month'/)
})

test('materials bucket expires noncurrent versions after 30 days', () => {
  const source = read('backend.ts')
  assert.match(source, /noncurrentVersionExpiration:\s*Duration\.days\(30\)/)
  assert.match(source, /expiredObjectDeleteMarker:\s*true/)
})

test('study Lambda has no api.x.ai escape hatch', () => {
  const chat = read('functions/xai-study/callChatModel.ts')
  const handler = read('functions/xai-study/handler.ts')
  assert.equal(chat.includes('api.x.ai'), false)
  assert.equal(chat.includes('XAI_API_KEY'), false)
  assert.equal(handler.includes('XAI_API_KEY'), false)
})

test('cohort Lambda can read bank domain tags and cannot write the bank', () => {
  const backend = read('backend.ts')
  const handler = read('functions/cohort-progress/handler.ts')
  assert.match(
    backend,
    /backend\.cohortProgress\.addEnvironment\('BANK_ITEM_TABLE_NAME', bankTable\.tableName\)/,
  )
  assert.match(backend, /bankTable\.grantReadData\(backend\.cohortProgress\.resources\.lambda\)/)
  assert.equal(
    backend.includes('bankTable.grantReadWriteData(backend.cohortProgress.resources.lambda)'),
    false,
  )
  assert.equal(
    backend.includes('bankTable.grantWriteData(backend.cohortProgress.resources.lambda)'),
    false,
  )
  assert.match(handler, /BANK_ITEM_TABLE_NAME/)
  assert.match(handler, /ProjectionExpression: 'id, cert, domainNumber'/)
  assert.match(handler, /scanBankDomainTags\(\)/)
  assert.match(handler, /bankTags,/)
})
