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
  allocateFullExam,
  attemptOwner,
  gradeStoredBankAnswer,
  isBankReviewer,
  isBankStatus,
  repairAnswerKey,
  repairStoredChoices,
  requireRemappedIndexes,
  reviewNoteUpdate,
  reviewerId,
  sampleItems,
  toStudentBankQuestion,
  type BankIdentity,
  type BankStatus,
  type StoredBankItem,
} from '../../../shared/bankReview.ts'
import { signDrawToken, verifyDrawToken } from '../../../shared/drawToken.ts'
import { sanitizeBankText } from '../../../shared/questionBank.ts'

type AppSyncEvent = {
  fieldName?: string
  info?: { fieldName?: string }
  arguments?: Record<string, unknown>
  identity?: BankIdentity | null
}

const client = DynamoDBDocumentClient.from(new DynamoDBClient({}))

function fieldName(event: AppSyncEvent): string {
  return event.info?.fieldName ?? event.fieldName ?? ''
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
    notes: typeof row.notes === 'string' ? row.notes : '',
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
    statuses.map(async (status) => [status, await countByStatus(cert, status)] as const),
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
  if (!Array.isArray(parsed)) throw new Error('answersJson must be a JSON array')
  const byId = new Map<string, string>()
  for (const row of parsed.slice(0, ticket.ids.length)) {
    if (!row || typeof row !== 'object') continue
    const record = row as { id?: unknown; answer?: unknown }
    const id = typeof record.id === 'string' ? record.id.trim() : ''
    if (!id || !allowed.has(id) || byId.has(id)) continue
    const answer = typeof record.answer === 'string' ? record.answer.slice(0, 2000) : ''
    byId.set(id, answer)
  }
  const results = []
  for (const id of ticket.ids) {
    const item = await getValidItem(id)
    if (!item) {
      throw new Error(
        'A question in this practice set is no longer available. Start again.',
      )
    }
    results.push(gradeStoredBankAnswer(item, byId.get(id) ?? ''))
  }
  if (results.length !== ticket.ids.length) {
    throw new Error('Grading incomplete. Start the practice set again.')
  }
  const mcCorrect = results.filter((row) => row.correct).length
  const mcTotal = results.length
  const scorePercent = mcTotal === 0 ? 0 : Math.round((mcCorrect / mcTotal) * 1000) / 10
  const attemptId = await saveBankAttempt({
    owner,
    scorePercent,
    mcCorrect,
    mcTotal,
    scope: typeof args.scope === 'string' ? args.scope.trim().slice(0, 500) : '',
    topicsJson: typeof args.topicsJson === 'string' ? args.topicsJson : '[]',
    questionsJson: typeof args.questionsJson === 'string' ? args.questionsJson : '[]',
    answers: byId,
    results,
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
      questions = parsed.filter((row) => row && typeof row === 'object') as Array<
        Record<string, unknown>
      >
    }
  } catch {
    questions = []
  }
  const byId = new Map(input.results.map((row) => [row.id, row]))
  if (questions.length !== input.results.length) {
    throw new Error(
      'Saved question count does not match graded results. Start again.',
    )
  }
  const scored = questions.map((question) => {
    const id = String(question.id ?? '').trim()
    const graded = byId.get(id)
    if (!graded) {
      throw new Error(`Missing grade for question ${id || '(unknown)'}.`)
    }
    const options = Array.isArray(question.options)
      ? question.options.map((option) => sanitizeBankText(String(option)))
      : []
    const correctIndexes = requireRemappedIndexes(options, graded.correctAnswers)
    const multi = graded.correctAnswers.length > 1
    return {
      id,
      type: question.type ?? (multi ? 'multi_select' : 'multiple_choice'),
      stem: sanitizeBankText(String(question.stem ?? '')),
      options,
      correctIndexes,
      correctIndex: multi ? undefined : correctIndexes[0],
      correctAnswer: multi ? undefined : graded.correctAnswers[0],
      correctAnswers: graded.correctAnswers,
      domainNumber: domainNumberOf(question.domainNumber),
      explanation: graded.explanation
        ? sanitizeBankText(graded.explanation)
        : undefined,
    }
  })
  const now = new Date().toISOString()
  const id = randomUUID()
  const answers: Record<string, string> = {}
  for (const [key, value] of input.answers) answers[key] = value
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
          retrieval: 'bank',
          form: input.form,
        }),
        topicsJson: input.topicsJson.slice(0, 4000),
        completedAt: now,
        createdAt: now,
        updatedAt: now,
      },
    }),
  )
  return id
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
  if (form === 'full') {
    const allocated = allocateFullExam(valid, fullExamQuotas(cert))
    picked = allocated.picked.slice(0, FULL_EXAM_QUESTIONS)
    untagged = allocated.untagged
    counts = allocated.counts
  } else {
    // Domain drills stay a random valid sample. This query accepts cert,
    // count, and form only, so the selected domain cannot filter the draw
    // until a later deploy adds that input. domainNumberForItem (used in
    // toStored) reads an explicit domain already on the item. It does not
    // guess from the stem, and it does not change which drill rows are picked.
    const count = Math.min(15, Math.max(1, Number(args.count) || 5))
    picked = sampleItems(valid, count)
  }
  const questions = picked.map(studentQuestion)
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
    complete: form === 'drill' ? questions.length > 0 : questions.length === FULL_EXAM_QUESTIONS,
    untagged,
    counts,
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
  const status = typeof args.status === 'string' && isBankStatus(args.status)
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
  if (!Array.isArray(parsed) || parsed.some((value) => typeof value !== 'string')) {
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
  if (!Array.isArray(parsed) || parsed.some((value) => typeof value !== 'number')) {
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
  const hasOptions = typeof rawOptions === 'string' && rawOptions.trim().length > 0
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
      const repaired = repairAnswerKey(stored.options, indexes, stored.stem, storedKeyCount)
      if (!repaired.ok) throw new Error(repaired.reason)
      updateExpression += ', correctIndexesJson = :correctIndexesJson, multiSelect = :multiSelect'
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
  try {
    const name = fieldName(event)
    const args = event.arguments ?? {}
    if (name === 'drawValidBankQuestions') {
      return await drawValidBankQuestions(args, event.identity)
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
    throw asPublicError(error)
  }
}
