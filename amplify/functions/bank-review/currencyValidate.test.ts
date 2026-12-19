import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { StoredBankItem } from '../../../shared/bankReview.ts'
import {
  buildCurrencyUserPrompt,
  checkBankItemCurrency,
  currencyPassFields,
  currencyValidateEnabled,
  mapPool,
  parseCurrencyVerdict,
  resolveCurrencyModel,
  shouldDemoteForCurrency,
  uncheckedTopUp,
} from './currencyValidate.ts'

const item: StoredBankItem = {
  id: 'clf:file:1',
  cert: 'clf',
  stem: 'What is the AWS shared responsibility model?',
  options: [
    'Customers own the cloud',
    'AWS owns customer data',
    'Shared controls',
    'Out of scope',
  ],
  correctIndexes: [2],
  multiSelect: false,
  explanations: [],
  tags: ['security'],
  domainNumber: 2,
  status: 'valid',
}

test('resolveCurrencyModel requires CURRENCY_MODEL and ignores Grok fallbacks', () => {
  assert.throws(() => resolveCurrencyModel({}), /CURRENCY_MODEL/)
  assert.throws(
    () => resolveCurrencyModel({ CHAT_MODEL: 'amazon.nova-micro-v1:0' }),
    /CURRENCY_MODEL/,
  )
  assert.equal(
    resolveCurrencyModel({ CURRENCY_MODEL: 'amazon.nova-micro-v1:0' }),
    'amazon.nova-micro-v1:0',
  )
})

test('CURRENCY_VALIDATE defaults off', () => {
  assert.equal(currencyValidateEnabled({}), false)
  assert.equal(currencyValidateEnabled({ CURRENCY_VALIDATE: '0' }), false)
  assert.equal(currencyValidateEnabled({ CURRENCY_VALIDATE: '1' }), true)
  assert.equal(currencyValidateEnabled({ CURRENCY_VALIDATE: 'true' }), true)
})

test('parseCurrencyVerdict requires an allowlisted source on pass', () => {
  const allowed = new Set([
    'https://docs.aws.amazon.com/whitepapers/latest/aws-overview/shared-responsibility-model.html',
  ])
  const pass = parseCurrencyVerdict(
    JSON.stringify({
      ok: true,
      sourceUrl:
        'https://docs.aws.amazon.com/whitepapers/latest/aws-overview/shared-responsibility-model.html',
      reason: 'matches',
    }),
    'model',
    allowed,
  )
  assert.equal(pass.ok, true)
  assert.ok(pass.sourceUrl?.includes('docs.aws.amazon.com'))

  const badHost = parseCurrencyVerdict(
    JSON.stringify({
      ok: true,
      sourceUrl: 'https://examdumps.example/aws',
      reason: 'nope',
    }),
    'model',
    allowed,
  )
  assert.equal(badHost.ok, false)

  const reject = parseCurrencyVerdict(
    JSON.stringify({ ok: false, reason: 'outdated key' }),
    'model',
    allowed,
  )
  assert.equal(reject.ok, false)
  assert.match(reject.reason, /outdated/)
})

test('checkBankItemCurrency uses chat and persists fields on pass', async () => {
  process.env.CURRENCY_MODEL = 'amazon.nova-micro-v1:0'
  const url =
    'https://docs.aws.amazon.com/whitepapers/latest/aws-overview/shared-responsibility-model.html'
  const verdict = await checkBankItemCurrency(item, {
    chat: async () =>
      JSON.stringify({
        ok: true,
        sourceUrl: url,
        reason: 'keyed answer matches excerpt',
      }),
  })
  assert.equal(verdict.ok, true)
  const fields = currencyPassFields(item, verdict, '2026-12-17T00:00:00.000Z')
  assert.ok(fields)
  assert.equal(fields?.sourceUrl, url)
  assert.equal(fields?.currencyValidatedAt, '2026-12-17T00:00:00.000Z')
  // Reviewer notes are never rewritten by a currency pass.
  assert.equal(fields?.notes, '')
})

test('currencyPassFields keeps reviewer notes and their citations', () => {
  const cited = {
    ...item,
    notes: 'Checked by TA. Source: https://docs.aws.amazon.com/a/b.html',
  }
  const fields = currencyPassFields(
    cited,
    {
      ok: true,
      rejected: false,
      reason: 'ok',
      model: 'm',
      sourceUrl: 'https://docs.aws.amazon.com/a/b.html',
    },
    '2026-12-17T00:00:00.000Z',
  )
  assert.equal(fields?.notes, cited.notes)
})

test('parseCurrencyVerdict rejects a URL that is not a reviewer cite', () => {
  const allowed = new Set(['https://docs.aws.amazon.com/a/b.html'])
  const verdict = parseCurrencyVerdict(
    JSON.stringify({
      ok: true,
      sourceUrl: 'https://docs.aws.amazon.com/made/up.html',
      reason: 'matches',
    }),
    'model',
    allowed,
  )
  assert.equal(verdict.ok, false)
  assert.equal(verdict.rejected, false)
  // An item with no cites may take any allowlisted official URL.
  const open = parseCurrencyVerdict(
    JSON.stringify({
      ok: true,
      sourceUrl: 'https://docs.aws.amazon.com/made/up.html',
      reason: 'matches',
    }),
    'model',
    new Set(),
  )
  assert.equal(open.ok, true)
})

test('checkBankItemCurrency fails closed when chat throws', async () => {
  process.env.CURRENCY_MODEL = 'amazon.nova-micro-v1:0'
  const verdict = await checkBankItemCurrency(item, {
    chat: async () => {
      throw new Error('bedrock currency check timed out')
    },
  })
  assert.equal(verdict.ok, false)
  assert.match(verdict.reason, /timed out/)
  assert.equal(
    currencyPassFields(item, verdict, '2026-12-17T00:00:00.000Z'),
    null,
  )
  assert.equal(shouldDemoteForCurrency(verdict), false)
})

test('demotion is off by default and needs an explicit model rejection', () => {
  const allowed = new Set<string>()
  const on = { CURRENCY_DEMOTE: '1' }
  const rejected = parseCurrencyVerdict(
    JSON.stringify({ ok: false, reason: 'outdated key' }),
    'model',
    allowed,
  )
  assert.equal(shouldDemoteForCurrency(rejected, {}), false)
  assert.equal(
    shouldDemoteForCurrency(rejected, { CURRENCY_DEMOTE: '0' }),
    false,
  )
  assert.equal(shouldDemoteForCurrency(rejected, on), true)

  const garbled = parseCurrencyVerdict('not json', 'model', allowed)
  assert.equal(garbled.ok, false)
  assert.equal(shouldDemoteForCurrency(garbled, on), false)

  const passNoCite = parseCurrencyVerdict(
    JSON.stringify({ ok: true, reason: 'matches' }),
    'model',
    allowed,
  )
  assert.equal(passNoCite.ok, false)
  assert.equal(shouldDemoteForCurrency(passNoCite, on), false)
})

test('uncheckedTopUp skips picked, demoted, and non-valid rows', () => {
  const rows: StoredBankItem[] = ['a', 'b', 'c', 'd'].map((id) => ({
    ...item,
    id,
  }))
  rows[3] = { ...rows[3]!, status: 'needs_edit' }
  const out = uncheckedTopUp(rows, new Set(['a']), 5, () => 0)
  assert.deepEqual(out.map((row) => row.id).sort(), ['b', 'c'])
  assert.deepEqual(uncheckedTopUp(rows, new Set(), 0), [])
})

test('buildCurrencyUserPrompt includes stem and keyed answers', () => {
  const prompt = buildCurrencyUserPrompt(item, [
    {
      fact: 'Shared responsibility.',
      sourceUrl:
        'https://docs.aws.amazon.com/whitepapers/latest/aws-overview/shared-responsibility-model.html',
    },
  ])
  assert.match(prompt, /shared responsibility/i)
  assert.match(prompt, /Shared controls/)
  assert.match(prompt, /\[ex-1\]/)
})

test('mapPool respects concurrency and order', async () => {
  const seen: number[] = []
  const out = await mapPool([1, 2, 3, 4], 2, async (n) => {
    seen.push(n)
    await new Promise((resolve) => setTimeout(resolve, 5))
    return n * 10
  })
  assert.deepEqual(out, [10, 20, 30, 40])
  assert.deepEqual(seen.sort(), [1, 2, 3, 4])
})
