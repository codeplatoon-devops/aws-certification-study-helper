import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb'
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
  bumpWrongOptionCounts,
  drawableValidItems,
  gradeStoredBankAnswer,
  isBankReviewer,
  isBankStatus,
  isCurrencyFresh,
  isStaffFlagged,
  preferCurrencyFresh,
  wrongOptionIndexes,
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
import {
  bankAttemptId,
  currencyCheckBatchSize,
  currencyCheckHasReserve,
  currencyCheckWindow,
  currencyDrawPlan,
  reportItemAllowed,
  studentDrawPayload,
  studentReporterHash,
} from '../../../shared/bankDrawGate.ts'
import { bankSourceHash } from '../../../shared/bankSourceHash.ts'
import { sanitizeStudentAnswer } from '../../../shared/bankText.ts'
import { signDrawToken, verifyDrawToken } from '../../../shared/drawToken.ts'
import { parsePermanentQuestionLabel } from '../../../shared/permanentQuestionNumber.ts'
import { emitMetric } from '../shared/metrics.ts'
import {
  checkBankItemCurrency,
  currencyPassFields,
  currencyValidateEnabled,
  mapPool,
  shouldDemoteForCurrency,
  uncheckedTopUp,
  type CurrencyVerdict,
} from './currencyValidate.ts'

type AppSyncEvent = {
  fieldName?: string
  info?: { fieldName?: string }
  arguments?: Record<string, unknown>
  identity?: BankIdentity | null
}

type BankReviewClient = {
  // DynamoDB DocumentClient page shapes stay untyped at this boundary.
  send: (command: unknown) => Promise<any>
}

const liveClient = DynamoDBDocumentClient.from(
  new DynamoDBClient({}),
) as unknown as BankReviewClient

let client: BankReviewClient = liveClient

/** Tests install a memory client. Production keeps the live DynamoDB client. */
export function installBankReviewClient(
  next: BankReviewClient | null,
): void {
  client = next ?? liveClient
}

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
    currencyQuarantined: row.currencyQuarantined === true,
    staffReviewedAt:
      typeof row.staffReviewedAt === 'string' ? row.staffReviewedAt : undefined,
    currencyRejectReason:
      typeof row.currencyRejectReason === 'string'
        ? row.currencyRejectReason
        : undefined,
    studentReportCount:
      typeof row.studentReportCount === 'number' ? row.studentReportCount : 0,
    missCount: typeof row.missCount === 'number' ? row.missCount : 0,
    attemptCount: typeof row.attemptCount === 'number' ? row.attemptCount : 0,
    wrongOptionCountsJson:
      typeof row.wrongOptionCountsJson === 'string'
        ? row.wrongOptionCountsJson
        : undefined,
  }
}

type CurrencyCheckFn = (item: StoredBankItem) => Promise<CurrencyVerdict>

let checkCurrency: CurrencyCheckFn = checkBankItemCurrency

/** Tests install a stub so draws do not call Bedrock. */
export function installCurrencyCheckForTests(next: CurrencyCheckFn | null): void {
  checkCurrency = next ?? checkBankItemCurrency
}

/** A verdict only applies if staff have not decided on the item since the read. */
function sameStaffDecision(item: StoredBankItem): {
  condition: string
  values: Record<string, string>
} {
  return item.staffReviewedAt
    ? {
        condition: 'staffReviewedAt = :seenReview',
        values: { ':seenReview': item.staffReviewedAt },
      }
    : { condition: 'attribute_not_exists(staffReviewedAt)', values: {} }
}

async function persistCurrencyPass(
  item: StoredBankItem,
  fields: NonNullable<ReturnType<typeof currencyPassFields>>,
): Promise<StoredBankItem> {
  const seen = sameStaffDecision(item)
  await client.send(
    new UpdateCommand({
      TableName: tableName(),
      Key: { id: item.id },
      ConditionExpression: `attribute_exists(id) AND ${seen.condition} AND (attribute_not_exists(currencyQuarantined) OR currencyQuarantined = :notQuarantined)`,
      UpdateExpression:
        'SET sourceUrl = :sourceUrl, currencyValidatedAt = :currencyValidatedAt, currencyModel = :currencyModel, notes = :notes, currencyQuarantined = :currencyQuarantined, updatedAt = :updatedAt REMOVE currencyRejectReason',
      ExpressionAttributeValues: {
        ':sourceUrl': fields.sourceUrl,
        ':currencyValidatedAt': fields.currencyValidatedAt,
        ':currencyModel': fields.currencyModel,
        ':notes': fields.notes,
        ':currencyQuarantined': false,
        ':notQuarantined': false,
        ...seen.values,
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
    currencyQuarantined: false,
    currencyRejectReason: undefined,
  }
}

function isConditionalCheckFailed(err: unknown): boolean {
  return (
    !!err &&
    typeof err === 'object' &&
    'name' in err &&
    (err as { name?: string }).name === 'ConditionalCheckFailedException'
  )
}

async function quarantineCurrencyReject(
  item: StoredBankItem,
  reason: string,
): Promise<boolean> {
  const seen = sameStaffDecision(item)
  let lastError: unknown
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await client.send(
        new UpdateCommand({
          TableName: tableName(),
          Key: { id: item.id },
          ConditionExpression: `attribute_exists(id) AND ${seen.condition}`,
          UpdateExpression:
            'SET currencyQuarantined = :currencyQuarantined, currencyRejectReason = :currencyRejectReason, updatedAt = :updatedAt',
          ExpressionAttributeValues: {
            ...seen.values,
            ':currencyQuarantined': true,
            ':currencyRejectReason': reason.slice(0, 240),
            ':updatedAt': new Date().toISOString(),
          },
        }),
      )
      return true
    } catch (err) {
      // Staff decided on this item, or it is gone, while the check ran.
      if (isConditionalCheckFailed(err)) return false
      lastError = err
    }
  }
  emitMetric('bank-review', 'CurrencyQuarantineFailed', 1)
  console.error(
    JSON.stringify({
      event: 'currency_quarantine_failed',
      id: item.id,
      message:
        lastError instanceof Error ? lastError.message : 'quarantine failed',
    }),
  )
  throw new Error(
    'A currency check could not quarantine a rejected question. Start again.',
  )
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
 * yet re-checked (reported as currencyUnchecked) unless the draw is fail-closed.
 */
async function pickCurrencyReady(
  valid: StoredBankItem[],
  need: number,
  maxValidate: number,
  allowUnchecked = true,
  window: { deadline: number; stopAt: number },
): Promise<{
  picked: StoredBankItem[]
  currencyChecked: number
  currencyCached: number
  currencyUnchecked: number
  demoted: string[]
  used: string[]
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
      used: picked.map((item) => item.id),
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

  // Keep checking stale rows after rejects until the draw is full, the
  // budget is spent, the pool is empty, or the shared deadline passes.
  while (true) {
    const stalePool = valid.filter(
      (item) => !used.has(item.id) && !freshOf(item),
    )
    const batchSize = currencyCheckBatchSize({
      need,
      picked: picked.length,
      checked: currencyChecked,
      maxValidate,
      staleRemaining: stalePool.length,
      deadlinePassed: Date.now() > window.deadline,
      remainingMs: window.stopAt - Date.now(),
    })
    if (batchSize <= 0) break
    const stale = sampleItems(stalePool, batchSize)
    let started = 0
    // Save each verdict as it lands so a late timeout keeps earlier passes.
    const saved = await mapPool(stale, 12, async (item) => {
      const at = Date.now()
      if (at > window.deadline || !currencyCheckHasReserve(at, window.stopAt)) {
        return null
      }
      started += 1
      const verdict = await checkCurrency(item)
      currencyChecked += 1
      used.add(item.id)
      if (verdict.rejected) {
        // Keep status=valid. Quarantine so the item cannot be drawn until staff clear it.
        emitMetric('bank-review', 'CurrencyRejected', 1)
        console.warn(
          JSON.stringify({
            event: 'currency_rejected',
            id: item.id,
            reason: verdict.reason,
            demoted: shouldDemoteForCurrency(verdict),
          }),
        )
        const quarantined = await quarantineCurrencyReject(item, verdict.reason)
        if (quarantined && shouldDemoteForCurrency(verdict)) {
          await markCurrencyFailed(item, verdict.reason)
          demoted.push(item.id)
        }
        return null
      }
      const fields = currencyPassFields(item, verdict, new Date().toISOString())
      if (!fields) return null
      try {
        return await persistCurrencyPass(item, fields)
      } catch (err) {
        // Quarantined, reviewed by staff, or removed while the check ran.
        if (isConditionalCheckFailed(err)) return null
        // A failed save must not cost the student their question.
        emitMetric('bank-review', 'CurrencyPersistFailed', 1)
        console.error(
          JSON.stringify({
            event: 'currency_persist_failed',
            id: item.id,
            message: err instanceof Error ? err.message : 'persist failed',
          }),
        )
        return item
      }
    })
    if (started === 0) break
    for (const item of saved) if (item) picked.push(item)
  }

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

  const topUp = allowUnchecked
    ? uncheckedTopUp(valid, used, need - picked.length)
    : []
  picked.push(...topUp)

  return {
    picked: picked.slice(0, need),
    currencyChecked,
    currencyCached,
    currencyUnchecked: topUp.length,
    demoted,
    used: [...used],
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

async function bumpWrongOptionsAtomic(
  itemId: string,
  wrong: number[],
): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const page = await client.send(
      new GetCommand({
        TableName: tableName(),
        Key: { id: itemId },
      }),
    )
    const current =
      typeof page.Item?.wrongOptionCountsJson === 'string'
        ? page.Item.wrongOptionCountsJson
        : undefined
    const next = bumpWrongOptionCounts(current, wrong)
    try {
      await client.send(
        new UpdateCommand({
          TableName: tableName(),
          Key: { id: itemId },
          ConditionExpression: current
            ? 'attribute_exists(id) AND wrongOptionCountsJson = :expected'
            : 'attribute_exists(id) AND attribute_not_exists(wrongOptionCountsJson)',
          UpdateExpression:
            'SET wrongOptionCountsJson = :wrongOptionCountsJson, updatedAt = :updatedAt',
          ExpressionAttributeValues: {
            ':wrongOptionCountsJson': next,
            ':updatedAt': new Date().toISOString(),
            ...(current ? { ':expected': current } : {}),
          },
        }),
      )
      return
    } catch (err) {
      if (!isConditionalCheckFailed(err)) throw err
    }
  }
  throw new Error('wrong-option counts did not save')
}

async function recordAttemptStats(
  results: Array<{ id: string; correct: boolean }>,
  itemsById: Map<string, StoredBankItem>,
  answers: Map<string, string>,
): Promise<void> {
  await Promise.all(
    results.map(async (result) => {
      const item = itemsById.get(result.id)
      if (!item) return
      try {
        await client.send(
          new UpdateCommand({
            TableName: tableName(),
            Key: { id: item.id },
            ConditionExpression: 'attribute_exists(id)',
            UpdateExpression:
              'SET updatedAt = :updatedAt ADD attemptCount :one, missCount :miss',
            ExpressionAttributeValues: {
              ':one': 1,
              ':miss': result.correct ? 0 : 1,
              ':updatedAt': new Date().toISOString(),
            },
          }),
        )
        if (!result.correct) {
          const wrong = wrongOptionIndexes(item, answers.get(result.id) ?? '')
          if (wrong.length > 0) {
            await bumpWrongOptionsAtomic(item.id, wrong)
          }
        }
      } catch (err) {
        emitMetric('bank-review', 'ItemStatsFailed', 1)
        console.error(
          JSON.stringify({
            event: 'item_stats_failed',
            id: result.id,
            message: err instanceof Error ? err.message : 'stats failed',
          }),
        )
      }
    }),
  )
}

async function findBankItemForReport(args: Record<string, unknown>): Promise<StoredBankItem> {
  const itemId = typeof args.itemId === 'string' ? args.itemId.trim() : ''
  if (itemId) {
    const page = await client.send(
      new GetCommand({ TableName: tableName(), Key: { id: itemId } }),
    )
    const stored = page.Item ? toStored(page.Item) : null
    if (!stored) throw new Error('Question not found')
    return stored
  }
  const label =
    typeof args.permanentLabel === 'string' ? args.permanentLabel.trim() : ''
  const parsed = parsePermanentQuestionLabel(label)
  if (!parsed) throw new Error('itemId or permanentLabel is required')
  const items = await queryByStatus(parsed.cert, 'valid', 2000)
  const match = items.find(
    (item) => item.permanentNumber === parsed.permanentNumber,
  )
  if (!match) throw new Error('Question not found')
  return match
}

async function reportBankItem(
  args: Record<string, unknown>,
  identity: BankIdentity | null | undefined,
) {
  const owner = requireOwner(identity)
  const ticket = verifyDrawToken(
    requireString(args.drawToken, 'drawToken'),
    owner,
    Date.now(),
    drawSecret(),
    { allowExpired: true },
  )
  if (!ticket.ok) throw new Error(ticket.reason)
  const item = await findBankItemForReport(args)
  if (!reportItemAllowed(ticket.ids, item.id)) {
    throw new Error('That question was not on this practice set.')
  }
  const hash = studentReporterHash(owner, item.id)
  try {
    await client.send(
      new UpdateCommand({
        TableName: tableName(),
        Key: { id: item.id },
        ConditionExpression:
          'attribute_exists(id) AND (attribute_not_exists(studentReporterHashes) OR NOT contains(studentReporterHashes, :hash))',
        UpdateExpression:
          'SET updatedAt = :updatedAt ADD studentReportCount :one, studentReporterHashes :hashes',
        ExpressionAttributeValues: {
          ':one': 1,
          ':hash': hash,
          ':hashes': new Set([hash]),
          ':updatedAt': new Date().toISOString(),
        },
      }),
    )
  } catch (err) {
    if (!isConditionalCheckFailed(err)) throw err
  }
  return { ok: true, itemId: item.id }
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
  const saved = await saveBankAttempt({
    owner,
    drawToken: requireString(args.drawToken, 'drawToken'),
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
  if (!saved.replayed) {
    await recordAttemptStats(results, itemsById, byId)
  }
  return { results, scorePercent, mcCorrect, mcTotal, attemptId: saved.id }
}

async function saveBankAttempt(input: {
  owner: string
  drawToken: string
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
}): Promise<{ id: string | null; replayed: boolean }> {
  const table = process.env.ATTEMPT_TABLE_NAME?.trim()
  let scope = input.scope
  if (!scope && input.form === 'full') {
    const firstId = input.results[0]?.id ?? ''
    scope = firstId.startsWith('aif:')
      ? 'AIF-C01 full practice exam'
      : 'CLF-C02 full practice exam'
  }
  if (!table || !scope) return { id: null, replayed: false }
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
  const id = bankAttemptId(input.owner, input.drawToken)
  const answers: Record<string, string> = {}
  for (const [key, value] of input.answers) {
    answers[key] = sanitizeStudentAnswer(value)
  }
  try {
    await client.send(
      new PutCommand({
        TableName: table,
        ConditionExpression: 'attribute_not_exists(id)',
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
            drawToken: input.drawToken,
          }),
          topicsJson: input.topicsJson.slice(0, 4000),
          source: 'official-bank',
          completedAt: now,
          createdAt: now,
          updatedAt: now,
        },
      }),
    )
  } catch (err) {
    if (isConditionalCheckFailed(err)) return { id, replayed: true }
    throw err
  }
  return { id, replayed: false }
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

  const valid = drawableValidItems(await queryByStatus(cert, 'valid', 2000))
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

type LambdaContext = { getRemainingTimeInMillis?: () => number }

async function drawValidBankQuestions(
  args: Record<string, unknown>,
  identity: BankIdentity | null | undefined,
  startedAt: number,
  context?: LambdaContext,
) {
  const cert = requireString(args.cert, 'cert')
  if (cert !== 'clf' && cert !== 'aif') {
    throw new Error('cert must be clf or aif')
  }
  const owner = requireOwner(identity)
  const form = args.form === 'full' ? 'full' : 'drill'
  const valid = drawableValidItems(await queryByStatus(cert, 'valid', 2000))
  let picked: StoredBankItem[]
  let untagged = 0
  let counts: Array<{ number: number; count: number }> = []
  let currencyChecked = 0
  let currencyCached = 0
  let currencyUnchecked = 0
  const plan = currencyDrawPlan({
    form,
    currencyValidate: currencyValidateEnabled(),
    need:
      form === 'full'
        ? FULL_EXAM_QUESTIONS
        : Math.min(15, Math.max(1, Number(args.count) || 5)),
  })
  const now = Date.now()
  const window = currencyCheckWindow({
    startedAt,
    now,
    deadlineMs: plan.deadlineMs,
    lambdaRemainingMs: context?.getRemainingTimeInMillis?.(),
  })
  if (form === 'full') {
    // Prefer currency-fresh domain fills. When validation is on, keep
    // checking stale rows until 65 pass, the budget is spent, or time runs out.
    const allocated = allocateFullExam(
      valid,
      fullExamQuotas(cert),
      Math.random,
      currencyValidateEnabled() ? (item) => isCurrencyFresh(item, now) : undefined,
    )
    const candidates = allocated.picked.slice(0, FULL_EXAM_QUESTIONS)
    untagged = allocated.untagged
    counts = allocated.counts
    const ready = await pickCurrencyReady(
      candidates,
      FULL_EXAM_QUESTIONS,
      plan.maxValidate,
      plan.allowUnchecked,
      window,
    )
    // If currency dropped domain-tagged rows, top up from the broader valid pool.
    if (ready.picked.length < FULL_EXAM_QUESTIONS) {
      const used = new Set([
        ...ready.used,
        ...ready.picked.map((item) => item.id),
        ...ready.demoted,
      ])
      const filler = await pickCurrencyReady(
        valid.filter((item) => !used.has(item.id)),
        FULL_EXAM_QUESTIONS - ready.picked.length,
        Math.max(0, plan.maxValidate - ready.currencyChecked),
        plan.allowUnchecked,
        window,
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
    const ready = await pickCurrencyReady(
      valid,
      count,
      plan.maxValidate,
      plan.allowUnchecked,
      window,
    )
    picked = ready.picked
    currencyChecked = ready.currencyChecked
    currencyCached = ready.currencyCached
    currencyUnchecked = ready.currencyUnchecked
  }
  const pickedQuestions = picked.map(studentQuestion)
  const facing = studentDrawPayload({ form, questions: pickedQuestions })
  const questions = facing.questions
  console.info(
    JSON.stringify({
      event: 'bank_draw',
      cert,
      form,
      available: valid.length,
      drawn: pickedQuestions.length,
      served: questions.length,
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
    complete: facing.complete,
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
  const flagged = args.flagged === true
  const status =
    typeof args.status === 'string' && isBankStatus(args.status)
      ? args.status
      : 'needs_edit'
  const limit = Math.min(20, Math.max(1, Number(args.limit) || 8))
  const offset = Math.max(0, Number(args.offset) || 0)
  const [listed, counts] = await Promise.all([
    queryByStatus(cert, flagged ? 'valid' : status, flagged ? 2000 : limit),
    statusCounts(cert),
  ])
  if (!flagged) {
    return {
      cert,
      status,
      flagged,
      items: listed,
      counts,
      nextOffset: null,
      flaggedTotal: 0,
    }
  }
  const flaggedItems = listed.filter(isStaffFlagged)
  const items = flaggedItems.slice(offset, offset + limit)
  const nextOffset =
    offset + items.length < flaggedItems.length ? offset + items.length : null
  return {
    cert,
    status: 'valid',
    flagged,
    items,
    counts,
    nextOffset,
    flaggedTotal: flaggedItems.length,
  }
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
  // staffReviewedAt changes only here, so in-flight currency checks can tell.
  let updateExpression =
    'SET #status = :status, reviewedBy = :reviewedBy, updatedAt = :updatedAt, staffReviewedAt = :updatedAt'
  if (status === 'valid') {
    updateExpression +=
      ', currencyQuarantined = :currencyQuarantined, studentReportCount = :studentReportCount'
    values[':currencyQuarantined'] = false
    values[':studentReportCount'] = 0
  }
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
    // Remember the ingested content so a later upsert keeps this repair.
    // A row reviewed earlier may already hold a repair, so leave its hash
    // unset and let ingest hold it when it differs from the CSV.
    if (!page.Item.ingestSourceHash && !page.Item.reviewedBy) {
      updateExpression +=
        ', ingestSourceHash = if_not_exists(ingestSourceHash, :ingestSourceHash)'
      values[':ingestSourceHash'] = bankSourceHash({
        stem: String(page.Item.stem ?? ''),
        optionsJson: String(page.Item.optionsJson ?? '[]'),
        correctIndexesJson: String(page.Item.correctIndexesJson ?? '[]'),
      })
    }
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
  if (status === 'valid') {
    updateExpression += ' REMOVE currencyRejectReason, studentReporterHashes'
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

export const handler = async (event: AppSyncEvent, context?: LambdaContext) => {
  const name = event?.info?.fieldName ?? event?.fieldName ?? ''
  try {
    const args = event.arguments ?? {}
    if (name === 'drawValidBankQuestions') {
      const started = Date.now()
      try {
        return await drawValidBankQuestions(args, event.identity, started, context)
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
    if (name === 'reportBankItem') {
      return await reportBankItem(args, event.identity)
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
