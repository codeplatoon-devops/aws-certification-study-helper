import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb'
import { randomUUID } from 'node:crypto'
import {
  domainNumberForItem,
  FULL_EXAM_QUESTIONS,
  fullExamQuotas,
} from '../../../shared/domains.ts'
import {
  clampBankFlashcardCount,
  draftsFromBankItems,
  pickBankFlashcardItems,
} from '../../../shared/bankFlashcards.ts'
import {
  allocateFullExam,
  attemptOwner,
  buildBoundBankSaveQuestions,
  gradeStoredBankAnswer,
  isBankReviewer,
  isBankStatus,
  isCurrencyFresh,
  preferCurrencyFresh,
  repairAnswerKey,
  repairStoredChoices,
  reviewNoteUpdate,
  reviewerId,
  sampleItems,
  toStudentBankQuestion,
  type BankIdentity,
  type BankStatus,
  type StoredBankItem,
} from '../../../shared/bankReview.ts'
import { sanitizeStudentAnswer } from '../../../shared/bankText.ts'
import { signDrawToken, verifyDrawToken } from '../../../shared/drawToken.ts'
import { emitMetric } from '../shared/metrics.ts'
import {
  checkBankItemCurrency,
  currencyPassFields,
  currencyValidateEnabled,
  mapPool,
  shouldDemoteForCurrency,
  uncheckedTopUp,
} from './currencyValidate.ts'

type AppSyncEvent = {
  fieldName?: string
  info?: { fieldName?: string }
  arguments?: Record<string, unknown>
  identity?: BankIdentity | null
}

const client = DynamoDBDocumentClient.from(new DynamoDBClient({}))

function requireString(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${name} is required`)
  }
  return value.trim()
}

function tableName(): string {
  const name = process.env.BANK_ITEM_TABLE_NAME?.trim()
  if (!name) throw new Error('BANK_ITEM_TABLE_NAME is not configured')
  return name
}

function indexName(): string {
  return process.env.BANK_ITEM_INDEX_NAME?.trim() || 'bankItemsByCertAndStatus'
}

function drawSecret(): string {
  const secret = process.env.DRAW_TOKEN_SECRET?.trim()
  if (!secret) throw new Error('Practice draws are not configured')
  return secret
}

function requireOwner(identity: BankIdentity | null | undefined): string {
  const owner = attemptOwner({
    sub: identity?.sub,
    username: identity?.username,
  })
  if (!owner) throw new Error('Sign in required')
  return owner
}

function asStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((item) => String(item))
  if (typeof raw !== 'string' || !raw.trim()) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.map((item) => String(item)) : []
  } catch {
    return []
  }
}

function domainNumberOf(raw: unknown): number | null {
  const value = typeof raw === 'number' ? raw : Number(raw)
  return Number.isInteger(value) && value >= 1 && value <= 5 ? value : null
}

function asIndexArray(raw: unknown): number[] {
  const values = asStringArray(
    typeof raw === 'string' || Array.isArray(raw) ? raw : [],
  )
  if (Array.isArray(raw)) {
    return raw
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value >= 0)
  }
  return values
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value >= 0)
}

function toStored(row: Record<string, unknown>): StoredBankItem | null {
  const cert = row.cert === 'aif' ? 'aif' : row.cert === 'clf' ? 'clf' : null
  const stem = typeof row.stem === 'string' ? row.stem.trim() : ''
  const status = typeof row.status === 'string' ? row.status : ''
  if (!cert || !stem || !isBankStatus(status)) return null
  const options = asStringArray(row.optionsJson)
  const correctIndexes = asIndexArray(row.correctIndexesJson)
  if (options.length < 2 || correctIndexes.length < 1) return null
  return {
    id: String(row.id),
    cert,
    stem,
    options,
    correctIndexes,
    multiSelect: correctIndexes.length > 1,
    explanations: asStringArray(row.explanationsJson),
    tags: asStringArray(row.tagsJson),
    domainNumber: domainNumberForItem({
      cert,
      domainNumber: row.domainNumber,
      domain: typeof row.domain === 'string' ? row.domain : null,
      tags: asStringArray(row.tagsJson),
      notes: typeof row.notes === 'string' ? row.notes : null,
    }),
    status,
    sourceFile: typeof row.sourceFile === 'string' ? row.sourceFile : undefined,
    questionNumber:
      typeof row.questionNumber === 'number' ? row.questionNumber : undefined,
    permanentNumber:
      typeof row.permanentNumber === 'number' ? row.permanentNumber : undefined,
    notes: typeof row.notes === 'string' ? row.notes : '',
    sourceUrl: typeof row.sourceUrl === 'string' ? row.sourceUrl : undefined,
    currencyValidatedAt:
      typeof row.currencyValidatedAt === 'string'
        ? row.currencyValidatedAt
        : undefined,
    currencyModel:
      typeof row.currencyModel === 'string' ? row.currencyModel : undefined,
  }
}

async function persistCurrencyPass(
  item: StoredBankItem,
  fields: NonNullable<ReturnType<typeof currencyPassFields>>,
): Promise<StoredBankItem> {
  await client.send(
    new UpdateCommand({
      TableName: tableName(),
      Key: { id: item.id },
      ConditionExpression: 'attribute_exists(id)',
      UpdateExpression:
        'SET sourceUrl = :sourceUrl, currencyValidatedAt = :currencyValidatedAt, currencyModel = :currencyModel, notes = :notes, updatedAt = :updatedAt',
      ExpressionAttributeValues: {
        ':sourceUrl': fields.sourceUrl,
        ':currencyValidatedAt': fields.currencyValidatedAt,
        ':currencyModel': fields.currencyModel,
        ':notes': fields.notes,
        ':updatedAt': fields.currencyValidatedAt,
      },
    }),
  )
  return {
    ...item,
    sourceUrl: fields.sourceUrl,
    currencyValidatedAt: fields.currencyValidatedAt,
    currencyModel: fields.currencyModel,
    notes: fields.notes,
  }
}

async function markCurrencyFailed(
  item: StoredBankItem,
  reason: string,
): Promise<void> {
  const note = `Currency check failed: ${reason.slice(0, 180)}`
  const prior = (item.notes ?? '').trim()
  const notes = prior.includes('Currency check failed:')
    ? prior
    : `${prior}${prior ? ' ' : ''}${note}`.slice(0, 1000)
  await client.send(
    new UpdateCommand({
      TableName: tableName(),
      Key: { id: item.id },
      ConditionExpression: 'attribute_exists(id)',
      UpdateExpression:
        'SET #status = :status, notes = :notes, updatedAt = :updatedAt',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: {
        ':status': 'needs_edit',
        ':notes': notes,
        ':updatedAt': new Date().toISOString(),
      },
    }),
  )
}

/**
 * Prefer fresh items. When currency validate is on, Bedrock-check stale
 * candidates up to the budget, then fill any gap with status=valid rows not
 * yet re-checked (reported as currencyUnchecked).
 */
/** Stop starting Bedrock currency checks after this long within one draw. */
const CURRENCY_DRAW_DEADLINE_MS = 12_000

async function pickCurrencyReady(
  valid: StoredBankItem[],
  need: number,
  maxValidate: number,
): Promise<{
  picked: StoredBankItem[]
  currencyChecked: number
  currencyCached: number
  currencyUnchecked: number
  demoted: string[]
}> {
  const now = Date.now()
  const freshOf = (item: StoredBankItem) => isCurrencyFresh(item, now)
  if (!currencyValidateEnabled()) {
    const picked = sampleItems(valid, need)
    const currencyCached = picked.filter(freshOf).length
    return {
      picked,
      currencyChecked: 0,
      currencyCached,
      currencyUnchecked: picked.length - currencyCached,
      demoted: [],
    }
  }

  const picked: StoredBankItem[] = []
  const used = new Set<string>()
  const takeFresh = preferCurrencyFresh(valid, need, freshOf).filter(freshOf)
  for (const item of takeFresh) {
    if (picked.length >= need) break
    picked.push(item)
    used.add(item.id)
  }
  let currencyCached = picked.length
  let currencyChecked = 0
  const demoted: string[] = []

  // Spend Bedrock only on slots fresh rows did not fill, and stop starting
  // new checks once the deadline passes so the draw returns inside AppSync's
  // ~30s limit. Whatever is left is filled with unchecked valid rows.
  const budget = Math.min(maxValidate, Math.max(0, need - picked.length))
  const stale =
    budget > 0
      ? sampleItems(
          valid.filter((item) => !used.has(item.id) && !freshOf(item)),
          budget,
        )
      : []
  const deadline = Date.now() + CURRENCY_DRAW_DEADLINE_MS
  const verdicts = (
    await mapPool(stale, 8, async (item) => {
      if (Date.now() > deadline) return null
      const verdict = await checkBankItemCurrency(item)
      return { item, verdict }
    })
  ).filter((row): row is NonNullable<typeof row> => row !== null)

  for (const { item, verdict } of verdicts) {
    if (picked.length >= need) break
    currencyChecked += 1
    if (verdict.rejected) {
      // Staff review signal. The item stays valid unless CURRENCY_DEMOTE=1.
      emitMetric('bank-review', 'CurrencyRejected', 1)
      console.warn(
        JSON.stringify({
          event: 'currency_rejected',
          id: item.id,
          reason: verdict.reason,
          demoted: shouldDemoteForCurrency(verdict),
        }),
      )
    }
    if (shouldDemoteForCurrency(verdict)) {
      await markCurrencyFailed(item, verdict.reason)
      used.add(item.id)
      demoted.push(item.id)
      continue
    }
    const fields = currencyPassFields(item, verdict, new Date().toISOString())
    if (!fields) continue
    try {
      picked.push(await persistCurrencyPass(item, fields))
    } catch (err) {
      // A failed save must not cost the student their question.
      emitMetric('bank-review', 'CurrencyPersistFailed', 1)
      console.error(
        JSON.stringify({
          event: 'currency_persist_failed',
          id: item.id,
          message: err instanceof Error ? err.message : 'persist failed',
        }),
      )
      picked.push(item)
    }
    used.add(item.id)
  }
  // Checked but not picked (rejected or inconclusive) must not be re-served
  // by the unchecked top-up below.
  for (const { item } of verdicts) used.add(item.id)

  // If still short, pull any remaining already-fresh rows not yet used.
  if (picked.length < need) {
    for (const item of sampleItems(
      valid.filter((row) => !used.has(row.id) && freshOf(row)),
      need - picked.length,
    )) {
      picked.push(item)
      used.add(item.id)
      currencyCached += 1
    }
  }

  const topUp = uncheckedTopUp(valid, used, need - picked.length)
  picked.push(...topUp)

  return {
    picked: picked.slice(0, need),
    currencyChecked,
    currencyCached,
    currencyUnchecked: topUp.length,
    demoted,
  }
}

async function queryByStatus(
  cert: 'clf' | 'aif',
  status: BankStatus,
  limit: number,
): Promise<StoredBankItem[]> {
  const items: StoredBankItem[] = []
  let startKey: Record<string, unknown> | undefined
  do {
    const page = await client.send(
      new QueryCommand({
        TableName: tableName(),
        IndexName: indexName(),
        KeyConditionExpression: 'cert = :cert AND #status = :status',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: { ':cert': cert, ':status': status },
        ExclusiveStartKey: startKey,
        Limit: Math.min(100, Math.max(1, limit - items.length)),
      }),
    )
    for (const row of page.Items ?? []) {
      const stored = toStored(row)
      if (stored) items.push(stored)
      if (items.length >= limit) return items
    }
    startKey = page.LastEvaluatedKey
  } while (startKey)
  return items
}

async function countByStatus(
  cert: 'clf' | 'aif',
  status: BankStatus,
): Promise<number> {
  let total = 0
  let startKey: Record<string, unknown> | undefined
  do {
    const page = await client.send(
      new QueryCommand({
        TableName: tableName(),
        IndexName: indexName(),
        KeyConditionExpression: 'cert = :cert AND #status = :status',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: { ':cert': cert, ':status': status },
        ExclusiveStartKey: startKey,
        Select: 'COUNT',
      }),
    )
    total += page.Count ?? 0
    startKey = page.LastEvaluatedKey
  } while (startKey)
  return total
}

async function statusCounts(cert: 'clf' | 'aif') {
  const statuses = [
    'pending_review',
    'valid',
    'needs_edit',
    'retire',
  ] as const satisfies readonly BankStatus[]
  const entries = await Promise.all(
    statuses.map(
      async (status) => [status, await countByStatus(cert, status)] as const,
    ),
  )
  return Object.fromEntries(entries) as Record<BankStatus, number>
}

function studentQuestion(item: StoredBankItem) {
  return toStudentBankQuestion(item)
}

async function getValidItem(id: string): Promise<StoredBankItem | null> {
  const page = await client.send(
    new GetCommand({
      TableName: tableName(),
      Key: { id },
    }),
  )
  if (!page.Item) return null
  const stored = toStored(page.Item)
  if (!stored || stored.status !== 'valid') return null
  return stored
}

async function gradeBankAttempt(
  args: Record<string, unknown>,
  identity: BankIdentity | null | undefined,
) {
  const owner = requireOwner(identity)
  const ticket = verifyDrawToken(
    requireString(args.drawToken, 'drawToken'),
    owner,
    Date.now(),
    drawSecret(),
  )
  if (!ticket.ok) throw new Error(ticket.reason)
  const allowed = new Set(ticket.ids)
  const raw = requireString(args.answersJson, 'answersJson')
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('answersJson must be a JSON array')
  }
  if (!Array.isArray(parsed))
    throw new Error('answersJson must be a JSON array')
  const byId = new Map<string, string>()
  for (const row of parsed.slice(0, ticket.ids.length)) {
    if (!row || typeof row !== 'object') continue
    const record = row as { id?: unknown; answer?: unknown }
    const id = typeof record.id === 'string' ? record.id.trim() : ''
    if (!id || !allowed.has(id) || byId.has(id)) continue
    const answer =
      typeof record.answer === 'string' ? record.answer.slice(0, 2000) : ''
    byId.set(id, answer)
  }
  const results = []
  const itemsById = new Map<string, StoredBankItem>()
  for (const id of ticket.ids) {
    const item = await getValidItem(id)
    if (!item) {
      throw new Error(
        'A question in this practice set is no longer available. Start again.',
      )
    }
    itemsById.set(id, item)
    results.push(gradeStoredBankAnswer(item, byId.get(id) ?? ''))
  }
  if (results.length !== ticket.ids.length) {
    throw new Error('Grading incomplete. Start the practice set again.')
  }
  const mcCorrect = results.filter((row) => row.correct).length
  const mcTotal = results.length
  const scorePercent =
    mcTotal === 0 ? 0 : Math.round((mcCorrect / mcTotal) * 1000) / 10
  const attemptId = await saveBankAttempt({
    owner,
    scorePercent,
    mcCorrect,
    mcTotal,
    scope:
      typeof args.scope === 'string' ? args.scope.trim().slice(0, 500) : '',
    topicsJson: typeof args.topicsJson === 'string' ? args.topicsJson : '[]',
    questionsJson:
      typeof args.questionsJson === 'string' ? args.questionsJson : '[]',
    answers: byId,
    results,
    expectedIds: ticket.ids,
    itemsById,
    form: ticket.ids.length === 65 ? 'full' : 'drill',
  })
  return { results, scorePercent, mcCorrect, mcTotal, attemptId }
}

async function saveBankAttempt(input: {
  owner: string
  scorePercent: number
  mcCorrect: number
  mcTotal: number
  scope: string
  topicsJson: string
  questionsJson: string
  answers: Map<string, string>
  results: Array<{ id: string; correctAnswers: string[]; explanation: string }>
  expectedIds: string[]
  itemsById: Map<string, StoredBankItem>
  form: 'full' | 'drill'
}): Promise<string | null> {
  const table = process.env.ATTEMPT_TABLE_NAME?.trim()
  let scope = input.scope
  if (!scope && input.form === 'full') {
    const firstId = input.results[0]?.id ?? ''
    scope = firstId.startsWith('aif:')
      ? 'AIF-C01 full practice exam'
      : 'CLF-C02 full practice exam'
  }
  if (!table || !scope) return null
  let questions: Array<Record<string, unknown>> = []
  try {
    const parsed = JSON.parse(input.questionsJson) as unknown
    if (Array.isArray(parsed)) {
      questions = parsed.filter(
        (row) => row && typeof row === 'object',
      ) as Array<Record<string, unknown>>
    }
  } catch {
    questions = []
  }
  const scored = buildBoundBankSaveQuestions({
    clientQuestions: questions,
    expectedIds: input.expectedIds,
    itemsById: input.itemsById,
    results: input.results,
    domainNumberOf,
  })
  const now = new Date().toISOString()
  const id = randomUUID()
  const answers: Record<string, string> = {}
  for (const [key, value] of input.answers) {
    answers[key] = sanitizeStudentAnswer(value)
  }
  await client.send(
    new PutCommand({
      TableName: table,
      Item: {
        id,
        __typename: 'Attempt',
        owner: input.owner,
        scope,
        questionCount: scored.length || input.mcTotal,
        scorePercent: input.scorePercent,
        mcCorrect: input.mcCorrect,
        mcTotal: input.mcTotal,
        writtenTotal: 0,
        usedSampleContext: false,
        payloadJson: JSON.stringify({
          questions: scored,
          answers,
          grades: [],
          gradingVersion: 2,
          mode: 'practice',
          questionSource: 'bank',
          retrieval: 'bank',
          form: input.form,
        }),
        topicsJson: input.topicsJson.slice(0, 4000),
        source: 'official-bank',
        completedAt: now,
        createdAt: now,
        updatedAt: now,
      },
    }),
  )
  return id
}

/**
 * Study flashcards from the validated bank only. Never returns distractors
 * or correctIndexes — only draft front/back text for edit-before-save.
 */
async function drawFlashcardsFromBank(
  args: Record<string, unknown>,
  identity: BankIdentity | null | undefined,
) {
  requireOwner(identity)
  // Off for release: this returns answer text for items the student has not
  // been graded on. Cards from a graded attempt are built client-side.
  if (
    !['1', 'true', 'yes'].includes(
      (process.env.BANK_FLASHCARD_DRAW ?? '').toLowerCase(),
    )
  ) {
    throw new Error(
      'Bank flashcard draw is turned off. Use cards from a graded attempt.',
    )
  }
  const certRaw = requireString(args.cert, 'cert')
  if (certRaw !== 'clf' && certRaw !== 'aif') {
    throw new Error('cert must be clf or aif')
  }
  const cert = certRaw
  const count = clampBankFlashcardCount(args.count)
  const domainRaw = args.domainNumber
  const domainNumber =
    typeof domainRaw === 'number' &&
    Number.isInteger(domainRaw) &&
    domainRaw >= 1
      ? domainRaw
      : typeof domainRaw === 'string' && /^\d+$/.test(domainRaw.trim())
        ? Number(domainRaw.trim())
        : null
  const topicHint =
    typeof args.topicHint === 'string' && args.topicHint.trim()
      ? args.topicHint.trim().slice(0, 120)
      : undefined

  const valid = await queryByStatus(cert, 'valid', 2000)
  const { items: picked, domainApplied } = pickBankFlashcardItems(valid, {
    cert,
    count,
    domainNumber,
  })
  // A domain topic label on cards drawn from the whole track would be wrong.
  const domainFellBack = domainNumber != null && !domainApplied
  const cards = draftsFromBankItems(
    picked,
    domainFellBack ? undefined : topicHint,
  )
  if (cards.length === 0) {
    throw new Error(
      domainNumber != null
        ? 'No validated bank questions for that track and domain yet.'
        : 'No validated bank questions for that track yet.',
    )
  }
  return {
    cert,
    domainNumber: domainNumber ?? null,
    domainApplied: domainNumber == null ? false : domainApplied,
    available: valid.length,
    requested: count,
    cards,
  }
}

async function drawValidBankQuestions(
  args: Record<string, unknown>,
  identity: BankIdentity | null | undefined,
) {
  const cert = requireString(args.cert, 'cert')
  if (cert !== 'clf' && cert !== 'aif') {
    throw new Error('cert must be clf or aif')
  }
  const owner = requireOwner(identity)
  const form = args.form === 'full' ? 'full' : 'drill'
  const valid = await queryByStatus(cert, 'valid', 2000)
  let picked: StoredBankItem[]
  let untagged = 0
  let counts: Array<{ number: number; count: number }> = []
  let currencyChecked = 0
  let currencyCached = 0
  let currencyUnchecked = 0
  if (form === 'full') {
    // Prefer currency-fresh domain fills. Cap Bedrock calls so a cold
    // 65-draw cannot blow the Lambda budget on day one.
    const allocated = allocateFullExam(valid, fullExamQuotas(cert))
    const candidates = allocated.picked.slice(0, FULL_EXAM_QUESTIONS)
    untagged = allocated.untagged
    counts = allocated.counts
    const ready = await pickCurrencyReady(candidates, FULL_EXAM_QUESTIONS, 10)
    // If currency dropped domain-tagged rows, top up from the broader valid pool.
    if (ready.picked.length < FULL_EXAM_QUESTIONS) {
      const used = new Set([
        ...ready.picked.map((item) => item.id),
        ...ready.demoted,
      ])
      const filler = await pickCurrencyReady(
        valid.filter((item) => !used.has(item.id)),
        FULL_EXAM_QUESTIONS - ready.picked.length,
        5,
      )
      picked = [...ready.picked, ...filler.picked].slice(0, FULL_EXAM_QUESTIONS)
      currencyChecked = ready.currencyChecked + filler.currencyChecked
      currencyCached = ready.currencyCached + filler.currencyCached
      currencyUnchecked = ready.currencyUnchecked + filler.currencyUnchecked
    } else {
      picked = ready.picked
      currencyChecked = ready.currencyChecked
      currencyCached = ready.currencyCached
      currencyUnchecked = ready.currencyUnchecked
    }
  } else {
    // Drills are a random valid sample with no domain filter. As of
    // 2026-12-17 no valid item carries a domain label, so a domain filter
    // would return nothing. Add one after the bank is domain-tagged.
    const count = Math.min(15, Math.max(1, Number(args.count) || 5))
    const ready = await pickCurrencyReady(valid, count, count)
    picked = ready.picked
    currencyChecked = ready.currencyChecked
    currencyCached = ready.currencyCached
    currencyUnchecked = ready.currencyUnchecked
  }
  const questions = picked.map(studentQuestion)
  console.info(
    JSON.stringify({
      event: 'bank_draw',
      cert,
      form,
      available: valid.length,
      drawn: questions.length,
      currencyChecked,
      currencyCached,
      currencyUnchecked,
    }),
  )
  const drawToken =
    questions.length === 0
      ? ''
      : signDrawToken({
          owner,
          ids: questions.map((question) => question.id),
          now: Date.now(),
          secret: drawSecret(),
        })
  return {
    cert,
    form,
    available: valid.length,
    complete:
      form === 'drill'
        ? questions.length > 0
        : questions.length === FULL_EXAM_QUESTIONS,
    untagged,
    counts,
    currencyChecked,
    currencyCached,
    currencyUnchecked,
    currencyValidate: currencyValidateEnabled(),
    questions,
    drawToken,
  }
}

function requireReviewer(identity: BankIdentity | null | undefined) {
  if (!isBankReviewer(identity)) {
    throw new Error('Only bank reviewers can validate questions.')
  }
}

async function listBankReviewQueue(
  args: Record<string, unknown>,
  identity: BankIdentity | null | undefined,
) {
  requireReviewer(identity)
  const cert = requireString(args.cert, 'cert')
  if (cert !== 'clf' && cert !== 'aif') {
    throw new Error('cert must be clf or aif')
  }
  const status =
    typeof args.status === 'string' && isBankStatus(args.status)
      ? args.status
      : 'needs_edit'
  const limit = Math.min(20, Math.max(1, Number(args.limit) || 8))
  const [items, counts] = await Promise.all([
    queryByStatus(cert, status, limit),
    statusCounts(cert),
  ])
  return { cert, status, items, counts }
}

function parseRepairOptions(raw: unknown): string[] {
  if (typeof raw !== 'string') {
    throw new Error('optionsJson must be a JSON array')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('optionsJson must be a JSON array')
  }
  if (
    !Array.isArray(parsed) ||
    parsed.some((value) => typeof value !== 'string')
  ) {
    throw new Error('optionsJson must be a JSON array')
  }
  return parsed
}

function parseRepairIndexes(raw: unknown): number[] {
  if (typeof raw !== 'string') {
    throw new Error('correctIndexesJson must be a JSON array')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('correctIndexesJson must be a JSON array')
  }
  if (
    !Array.isArray(parsed) ||
    parsed.some((value) => typeof value !== 'number')
  ) {
    throw new Error('correctIndexesJson must be a JSON array')
  }
  return parsed
}

async function setBankItemStatus(
  args: Record<string, unknown>,
  identity: BankIdentity | null | undefined,
) {
  requireReviewer(identity)
  const id = requireString(args.id, 'id')
  const status = requireString(args.status, 'status')
  if (!isBankStatus(status) || status === 'pending_review') {
    throw new Error('status must be valid, needs_edit, or retire')
  }
  const noteUpdate = reviewNoteUpdate(args.notes)
  const values: Record<string, unknown> = {
    ':status': status,
    ':reviewedBy': reviewerId(identity),
    ':updatedAt': new Date().toISOString(),
  }
  let updateExpression =
    'SET #status = :status, reviewedBy = :reviewedBy, updatedAt = :updatedAt'
  if (noteUpdate.write) {
    updateExpression += ', notes = :notes'
    values[':notes'] = noteUpdate.notes
  }
  const rawKey = args.correctIndexesJson
  const rawOptions = args.optionsJson
  const hasKey = typeof rawKey === 'string' && rawKey.trim().length > 0
  const hasOptions =
    typeof rawOptions === 'string' && rawOptions.trim().length > 0
  if (hasKey || hasOptions) {
    const page = await client.send(
      new GetCommand({
        TableName: tableName(),
        Key: { id },
      }),
    )
    if (!page.Item) throw new Error('Question not found')
    const stored = toStored(page.Item)
    if (!stored) throw new Error('Question cannot be repaired')
    const indexes = hasKey ? parseRepairIndexes(rawKey) : stored.correctIndexes
    const storedKeyCount = stored.correctIndexes.length
    if (hasOptions) {
      const repaired = repairStoredChoices(
        stored.options,
        parseRepairOptions(rawOptions),
        indexes,
        stored.stem,
        storedKeyCount,
      )
      if (!repaired.ok) throw new Error(repaired.reason)
      updateExpression +=
        ', optionsJson = :optionsJson, correctIndexesJson = :correctIndexesJson, multiSelect = :multiSelect'
      values[':optionsJson'] = JSON.stringify(repaired.options)
      values[':correctIndexesJson'] = JSON.stringify(repaired.correctIndexes)
      values[':multiSelect'] = repaired.multiSelect
    } else {
      const repaired = repairAnswerKey(
        stored.options,
        indexes,
        stored.stem,
        storedKeyCount,
      )
      if (!repaired.ok) throw new Error(repaired.reason)
      updateExpression +=
        ', correctIndexesJson = :correctIndexesJson, multiSelect = :multiSelect'
      values[':correctIndexesJson'] = JSON.stringify(repaired.correctIndexes)
      values[':multiSelect'] = repaired.multiSelect
    }
  }
  await client.send(
    new UpdateCommand({
      TableName: tableName(),
      Key: { id },
      ConditionExpression: 'attribute_exists(id)',
      UpdateExpression: updateExpression,
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: values,
    }),
  )
  return { id, status }
}

function asPublicError(error: unknown): Error {
  const message = error instanceof Error ? error.message : 'Bank request failed'
  if (
    message.includes('not authorized') ||
    message.includes('AccessDenied') ||
    message.includes('arn:aws')
  ) {
    return new Error('The question bank is temporarily unavailable.')
  }
  return error instanceof Error ? error : new Error(message)
}

export const handler = async (event: AppSyncEvent) => {
  const name = event?.info?.fieldName ?? event?.fieldName ?? ''
  try {
    const args = event.arguments ?? {}
    if (name === 'drawValidBankQuestions') {
      const started = Date.now()
      try {
        return await drawValidBankQuestions(args, event.identity)
      } finally {
        emitMetric('bank-review', 'BankDrawLatencyMs', Date.now() - started, 'Milliseconds')
      }
    }
    if (name === 'drawFlashcardsFromBank') {
      return await drawFlashcardsFromBank(args, event.identity)
    }
    if (name === 'gradeBankAttempt') {
      return await gradeBankAttempt(args, event.identity)
    }
    if (name === 'listBankReviewQueue') {
      return await listBankReviewQueue(args, event.identity)
    }
    if (name === 'setBankItemStatus') {
      return await setBankItemStatus(args, event.identity)
    }
    throw new Error(`Unsupported field: ${name || 'unknown'}`)
  } catch (error) {
    const publicError = asPublicError(error)
    console.error(
      JSON.stringify({
        source: 'bank-review',
        level: 'error',
        event: name || 'unknown',
        message: publicError.message.slice(0, 300),
      }),
    )
    throw publicError
  }
}
