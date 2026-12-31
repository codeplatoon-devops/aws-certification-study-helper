import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import {
  handler,
  installBankReviewClient,
  installCurrencyCheckForTests,
} from './handler.ts'
import type { StoredBankItem } from '../../../shared/bankReview.ts'
import { bankSourceHash } from '../../../shared/bankSourceHash.ts'
import { fullExamQuotas } from '../../../shared/domains.ts'
import type { CurrencyVerdict } from './currencyValidate.ts'
import { bankItemRow, MemoryBankReviewStore } from './memoryStore.ts'

const BANK_TABLE = 'BankItem-test'
const ATTEMPT_TABLE = 'Attempt-test'
const DRAW_SECRET = 'test-draw-secret'

const student = { sub: 'student-1', username: 'ada' }
const reviewer = { sub: 'reviewer-1', groups: ['bank-reviewers'] }

const savedEnv: Record<string, string | undefined> = {}

function setEnv(key: string, value: string | undefined) {
  if (!(key in savedEnv)) savedEnv[key] = process.env[key]
  if (value === undefined) delete process.env[key]
  else process.env[key] = value
}

afterEach(() => {
  installBankReviewClient(null)
  installCurrencyCheckForTests(null)
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  for (const key of Object.keys(savedEnv)) delete savedEnv[key]
})

function withMemory(seed: Array<Record<string, unknown>> = []) {
  setEnv('BANK_ITEM_TABLE_NAME', BANK_TABLE)
  setEnv('BANK_ITEM_INDEX_NAME', 'bankItemsByCertAndStatus')
  setEnv('ATTEMPT_TABLE_NAME', ATTEMPT_TABLE)
  setEnv('DRAW_TOKEN_SECRET', DRAW_SECRET)
  setEnv('CURRENCY_VALIDATE', '0')
  const store = new MemoryBankReviewStore()
  for (const row of seed) store.putRow(BANK_TABLE, row)
  installBankReviewClient({ send: (command) => store.send(command) })
  return store
}

function seedValid(count: number, prefix = 'clf:file') {
  return Array.from({ length: count }, (_, index) =>
    bankItemRow({
      id: `${prefix}:${index + 1}`,
      permanentNumber: index + 1,
    }),
  )
}

test('a short full exam returns no questions and no draw token', async () => {
  withMemory(seedValid(10))
  const result = (await handler({
    fieldName: 'drawValidBankQuestions',
    arguments: { cert: 'clf', form: 'full', count: 65 },
    identity: student,
  })) as {
    questions: unknown[]
    drawToken: string
    complete: boolean
  }
  assert.deepEqual(result.questions, [])
  assert.equal(result.drawToken, '')
  assert.equal(result.complete, false)
})

test('a report for an id that was not on the draw token is rejected', async () => {
  const store = withMemory(seedValid(6))
  const draw = (await handler({
    fieldName: 'drawValidBankQuestions',
    arguments: { cert: 'clf', count: 3 },
    identity: student,
  })) as { questions: Array<{ id: string }>; drawToken: string }
  assert.equal(draw.questions.length, 3)
  const drawn = new Set(draw.questions.map((question) => question.id))
  const outsider = [...store.table(BANK_TABLE).keys()].find((id) => !drawn.has(id))
  assert.ok(outsider)
  await assert.rejects(
    () =>
      handler({
        fieldName: 'reportBankItem',
        arguments: { itemId: outsider, drawToken: draw.drawToken },
        identity: student,
      }),
    /not on this practice set/,
  )
})

test('grade save writes examNumber from client question order', async () => {
  const store = withMemory(seedValid(4))
  const draw = (await handler({
    fieldName: 'drawValidBankQuestions',
    arguments: { cert: 'clf', count: 3 },
    identity: student,
  })) as { questions: Array<{ id: string; stem: string; options: string[] }>; drawToken: string }
  assert.equal(draw.questions.length, 3)
  const clientOrder = [...draw.questions].reverse()
  const answers = clientOrder.map((question) => ({
    id: question.id,
    answer: question.options[0],
  }))
  const graded = (await handler({
    fieldName: 'gradeBankAttempt',
    arguments: {
      drawToken: draw.drawToken,
      answersJson: JSON.stringify(answers),
      questionsJson: JSON.stringify(clientOrder),
      scope: 'CLF-C02 drill',
      topicsJson: '[]',
    },
    identity: student,
  })) as { attemptId: string }
  assert.ok(graded.attemptId)
  const saved = store.getRow(ATTEMPT_TABLE, graded.attemptId)
  assert.ok(saved)
  const payload = JSON.parse(String(saved.payloadJson)) as {
    questions: Array<{ id: string; examNumber: number }>
    drawToken?: string
  }
  assert.deepEqual(
    payload.questions.map((question) => question.id),
    clientOrder.map((question) => question.id),
  )
  assert.deepEqual(
    payload.questions.map((question) => question.examNumber),
    [1, 2, 3],
  )
  assert.equal(payload.drawToken, draw.drawToken)
})

const PASS: CurrencyVerdict = {
  ok: true,
  rejected: false,
  sourceUrl: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/Welcome.html',
  reason: 'passed',
  model: 'test-model',
}
const REJECT: CurrencyVerdict = {
  ok: false,
  rejected: true,
  reason: 'key looks stale',
  model: 'test-model',
}

type DrawResult = {
  questions: Array<{ id: string }>
  drawToken: string
  complete: boolean
  currencyChecked: number
  currencyCached: number
}

function withCurrency(
  seed: Array<Record<string, unknown>>,
  check: (item: StoredBankItem) => Promise<CurrencyVerdict>,
) {
  const store = withMemory(seed)
  setEnv('CURRENCY_VALIDATE', '1')
  setEnv('CURRENCY_DEMOTE', '0')
  installCurrencyCheckForTests(check)
  return store
}

/** A full exam's worth of rows per copy, spread across the CLF domains. */
function examRows(copies: number, freshCopies = 0) {
  const rows: Array<Record<string, unknown>> = []
  for (let copy = 0; copy < copies; copy += 1) {
    for (const quota of fullExamQuotas('clf')) {
      for (let i = 0; i < quota.count; i += 1) {
        rows.push({
          ...bankItemRow({ id: `clf:c${copy}:${quota.number}-${i}` }),
          domainNumber: quota.number,
          ...(copy < freshCopies
            ? { currencyValidatedAt: new Date().toISOString() }
            : {}),
        })
      }
    }
  }
  return rows
}

function drawFull(context?: { getRemainingTimeInMillis: () => number }) {
  return handler(
    {
      fieldName: 'drawValidBankQuestions',
      arguments: { cert: 'clf', form: 'full', count: 65 },
      identity: student,
    },
    context,
  ) as Promise<DrawResult>
}

test('a currency pass cannot clear a quarantine written during the check', async () => {
  const store = withCurrency(seedValid(1), async (item) => {
    store.putRow(BANK_TABLE, {
      ...store.getRow(BANK_TABLE, item.id),
      currencyQuarantined: true,
      currencyRejectReason: 'rejected by another draw',
    })
    return PASS
  })
  const draw = (await handler({
    fieldName: 'drawValidBankQuestions',
    arguments: { cert: 'clf', count: 1 },
    identity: student,
  })) as DrawResult
  assert.deepEqual(draw.questions, [])
  const saved = store.getRow(BANK_TABLE, 'clf:file:1')
  assert.equal(saved?.currencyQuarantined, true)
  assert.equal(saved?.currencyRejectReason, 'rejected by another draw')
  assert.equal(saved?.currencyValidatedAt, undefined)
})

test('a full exam serves already-checked items without new checks', async () => {
  withCurrency(examRows(3, 1), async () => PASS)
  const draw = await drawFull()
  assert.equal(draw.complete, true)
  assert.equal(draw.currencyChecked, 0)
  assert.equal(draw.currencyCached, 65)
  assert.ok(draw.questions.every((q) => q.id.startsWith('clf:c0:')))
})

test('a full exam fails closed and quarantines rejects when checks cannot fill 65', async () => {
  const store = withCurrency(examRows(1), async (item) =>
    item.id.endsWith('-0') ? REJECT : PASS,
  )
  const draw = await drawFull()
  assert.deepEqual(draw.questions, [])
  assert.equal(draw.drawToken, '')
  assert.equal(draw.complete, false)
  const rejected = store.getRow(BANK_TABLE, 'clf:c0:1-0')
  assert.equal(rejected?.currencyQuarantined, true)
  assert.equal(rejected?.status, 'valid')
  assert.ok(store.getRow(BANK_TABLE, 'clf:c0:1-1')?.currencyValidatedAt)
})

test('a full exam with too little Lambda time starts no checks and fails closed', async () => {
  let calls = 0
  withCurrency(examRows(1), async () => {
    calls += 1
    return PASS
  })
  const draw = await drawFull({ getRemainingTimeInMillis: () => 5_000 })
  assert.equal(calls, 0)
  assert.deepEqual(draw.questions, [])
  assert.equal(draw.complete, false)
})

test('checks stop mid-batch once the time reserve is gone', async (t) => {
  let clock = Date.now()
  t.mock.method(Date, 'now', () => clock)
  let calls = 0
  withCurrency(examRows(1), async () => {
    calls += 1
    await Promise.resolve()
    clock += 1_000
    return PASS
  })
  const draw = await drawFull()
  assert.ok(calls > 12 && calls < 65, `started ${calls} checks`)
  assert.deepEqual(draw.questions, [])
  assert.equal(draw.complete, false)
})

test('a full exam fills from checked items in other domains', async () => {
  const spare = Array.from({ length: 65 }, (_, i) => ({
    ...bankItemRow({ id: `clf:spare:${i}` }),
    domainNumber: 1,
    currencyValidatedAt: new Date().toISOString(),
  }))
  withCurrency([...examRows(1), ...spare], async () => ({
    ok: false,
    rejected: false,
    reason: 'timed out',
    model: 'test-model',
  }))
  const draw = await drawFull()
  assert.equal(draw.complete, true)
  assert.equal(draw.currencyCached, 65)
})

test('a staff repair records the content it replaced', async () => {
  const [row] = seedValid(1)
  const store = withMemory([row!])
  for (const key of [1, 2]) {
    await handler({
      fieldName: 'setBankItemStatus',
      arguments: {
        id: row!.id,
        status: 'valid',
        correctIndexesJson: JSON.stringify([key]),
      },
      identity: reviewer,
    })
  }
  const saved = store.getRow(BANK_TABLE, String(row!.id))
  assert.equal(saved?.correctIndexesJson, '[2]')
  assert.equal(saved?.ingestSourceHash, bankSourceHash(row as Record<string, string>))
})

test('a staff save on an earlier-reviewed row does not invent a source hash', async () => {
  const row = { ...seedValid(1)[0]!, reviewedBy: 'earlier-reviewer' }
  const store = withMemory([row])
  await handler({
    fieldName: 'setBankItemStatus',
    arguments: { id: 'clf:file:1', status: 'valid', correctIndexesJson: '[0]' },
    identity: reviewer,
  })
  assert.equal(store.getRow(BANK_TABLE, 'clf:file:1')?.ingestSourceHash, undefined)
})

for (const [label, verdict] of [
  ['reject', REJECT],
  ['pass', PASS],
] as const) {
  test(`a late currency ${label} does not override a newer staff decision`, async () => {
    const store = withCurrency(
      [{ ...seedValid(1)[0]!, staffReviewedAt: '2026-12-01T00:00:00.000Z' }],
      async (item) => {
        await handler({
          fieldName: 'setBankItemStatus',
          arguments: { id: item.id, status: 'valid' },
          identity: reviewer,
        })
        return verdict
      },
    )
    setEnv('CURRENCY_DEMOTE', '1')
    const draw = (await handler({
      fieldName: 'drawValidBankQuestions',
      arguments: { cert: 'clf', count: 1 },
      identity: student,
    })) as DrawResult
    assert.deepEqual(draw.questions, [])
    const saved = store.getRow(BANK_TABLE, 'clf:file:1')
    assert.equal(saved?.currencyQuarantined, false)
    assert.equal(saved?.status, 'valid')
    assert.equal(saved?.currencyValidatedAt, undefined)
  })
}

test('flagged queue pages remaining staff items', async () => {
  withMemory(
    Array.from({ length: 25 }, (_, index) =>
      bankItemRow({
        id: `clf:flagged:${String(index + 1).padStart(2, '0')}`,
        currencyQuarantined: true,
        permanentNumber: index + 1,
      }),
    ),
  )
  const first = (await handler({
    fieldName: 'listBankReviewQueue',
    arguments: { cert: 'clf', flagged: true, limit: 20, offset: 0 },
    identity: reviewer,
  })) as {
    items: Array<{ id: string }>
    flaggedTotal: number
    nextOffset: number | null
  }
  assert.equal(first.flaggedTotal, 25)
  assert.equal(first.items.length, 20)
  assert.equal(first.nextOffset, 20)
  const second = (await handler({
    fieldName: 'listBankReviewQueue',
    arguments: { cert: 'clf', flagged: true, limit: 20, offset: 20 },
    identity: reviewer,
  })) as {
    items: Array<{ id: string }>
    flaggedTotal: number
    nextOffset: number | null
  }
  assert.equal(second.items.length, 5)
  assert.equal(second.nextOffset, null)
})
