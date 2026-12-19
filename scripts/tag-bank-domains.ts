/**
 * Tag valid BankItem rows with a high-confidence exam domain.
 *
 *   BANK_ITEM_TABLE_NAME=BankItem-... npm run tag:domains -- --dry-run
 *   BANK_ITEM_TABLE_NAME=BankItem-... npm run tag:domains
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  DynamoDBDocumentClient,
  ScanCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb'
import {
  alreadyTagged,
  buildDomainTagPrompt,
  parseDomainTagVerdict,
  resolveDomainTagModel,
  tagDecision,
  type DomainTagVerdict,
} from '../shared/bankDomainTag.ts'
import type { CertTrackId } from '../shared/domains.ts'

const dryRun = process.argv.includes('--dry-run')
process.env.AWS_PROFILE = 'codeplatoon'
process.env.AWS_REGION = 'us-east-1'

const account = execFileSync(
  'aws',
  ['sts', 'get-caller-identity', '--query', 'Account', '--output', 'text'],
  { encoding: 'utf8', env: process.env },
).trim()
if (account !== '388691194728') {
  throw new Error(`Refusing to tag domains in account ${account}`)
}

const table = process.env.BANK_ITEM_TABLE_NAME?.trim()
if (!table) throw new Error('Set BANK_ITEM_TABLE_NAME')

const client = DynamoDBDocumentClient.from(new DynamoDBClient({ region: 'us-east-1' }))

type BankRow = {
  id: string
  cert: CertTrackId
  stem: string
  options: string[]
  tags: string[]
  explanation: string
  domainNumber: number | null
}

function parseJsonArray(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.map((item) => String(item)) : []
  } catch {
    return []
  }
}

async function scanValid(): Promise<BankRow[]> {
  const rows: BankRow[] = []
  let startKey: Record<string, unknown> | undefined
  do {
    const page = await client.send(
      new ScanCommand({
        TableName: table,
        ProjectionExpression:
          'id, cert, stem, optionsJson, tagsJson, explanationsJson, domainNumber, #st',
        ExpressionAttributeNames: { '#st': 'status' },
        ExclusiveStartKey: startKey,
      }),
    )
    for (const item of page.Items ?? []) {
      if (item.status !== 'valid') continue
      const cert = item.cert === 'aif' ? 'aif' : item.cert === 'clf' ? 'clf' : null
      const id = typeof item.id === 'string' ? item.id.trim() : ''
      if (!cert || !id) continue
      const explanations = parseJsonArray(item.explanationsJson)
      rows.push({
        id,
        cert,
        stem: typeof item.stem === 'string' ? item.stem : '',
        options: parseJsonArray(item.optionsJson),
        tags: parseJsonArray(item.tagsJson),
        explanation: explanations[0] ?? '',
        domainNumber:
          item.domainNumber == null
            ? null
            : typeof item.domainNumber === 'number' && Number.isInteger(item.domainNumber)
              ? item.domainNumber
              : Number.NaN,
      })
    }
    startKey = page.LastEvaluatedKey
  } while (startKey)
  return rows
}

const validItemCondition = {
  ConditionExpression: 'attribute_exists(id) AND #st = :valid',
  ExpressionAttributeNames: { '#st': 'status' },
} as const

function isConditionalCheckFailed(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error != null &&
    'name' in error &&
    error.name === 'ConditionalCheckFailedException'
  )
}

async function writeDomain(id: string, domainNumber: number): Promise<void> {
  await client.send(
    new UpdateCommand({
      TableName: table,
      Key: { id },
      ...validItemCondition,
      UpdateExpression: 'SET domainNumber = :domain, updatedAt = :updatedAt',
      ExpressionAttributeValues: {
        ':domain': domainNumber,
        ':updatedAt': new Date().toISOString(),
        ':valid': 'valid',
      },
    }),
  )
}

async function clearDomain(id: string): Promise<void> {
  await client.send(
    new UpdateCommand({
      TableName: table,
      Key: { id },
      ...validItemCondition,
      UpdateExpression: 'REMOVE domainNumber SET updatedAt = :updatedAt',
      ExpressionAttributeValues: {
        ':updatedAt': new Date().toISOString(),
        ':valid': 'valid',
      },
    }),
  )
}

const { ConverseCommand, BedrockRuntimeClient } = await import(
  '@aws-sdk/client-bedrock-runtime'
)
const bedrock = new BedrockRuntimeClient({ region: 'us-east-1' })

async function classify(row: BankRow, modelId: string): Promise<DomainTagVerdict> {
  const prompt = buildDomainTagPrompt(row)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20000)
  try {
    const result = await bedrock.send(
      new ConverseCommand({
        modelId,
        system: [{ text: prompt.system }],
        messages: [{ role: 'user', content: [{ text: prompt.user }] }],
        inferenceConfig: { maxTokens: 256 },
      }),
      { abortSignal: controller.signal },
    )
    const text = result.output?.message?.content?.[0]?.text ?? ''
    return parseDomainTagVerdict(text)
  } finally {
    clearTimeout(timer)
  }
}

function pickSpread(
  rows: Array<{ id: string; cert: CertTrackId; domainNumber: number | null; stem: string }>,
  cert: CertTrackId,
  limit: number,
) {
  const tagged = rows.filter((row) => row.cert === cert && row.domainNumber != null)
  const byDomain = new Map<number, typeof tagged>()
  for (const row of tagged) {
    const list = byDomain.get(row.domainNumber!) ?? []
    list.push(row)
    byDomain.set(row.domainNumber!, list)
  }
  const picked: typeof tagged = []
  while (picked.length < limit) {
    let added = false
    for (const list of byDomain.values()) {
      const next = list.shift()
      if (!next) continue
      picked.push(next)
      added = true
      if (picked.length === limit) break
    }
    if (!added) break
  }
  return picked
}

const domainTagModel = resolveDomainTagModel()
const rows = await scanValid()
let skipped = 0
let written = 0
let proposedWrites = 0
let leftEmpty = 0
let failed = 0
const taggedNow: Array<{
  id: string
  cert: CertTrackId
  domainNumber: number | null
  stem: string
}> = []

for (const row of rows) {
  let verdict: DomainTagVerdict = { domainNumber: null, confidence: '', reason: '' }
  try {
    if (!alreadyTagged(row.cert, row.domainNumber)) {
      verdict = await classify(row, domainTagModel)
    }
  } catch {
    failed += 1
    leftEmpty += 1
    if (
      !dryRun &&
      row.domainNumber != null &&
      !alreadyTagged(row.cert, row.domainNumber)
    ) {
      try {
        await clearDomain(row.id)
      } catch (error) {
        if (!isConditionalCheckFailed(error)) throw error
      }
    }
    taggedNow.push({ ...row, domainNumber: null })
    continue
  }
  const decision = tagDecision({
    cert: row.cert,
    currentDomain: row.domainNumber,
    verdict,
    dryRun,
  })
  if (decision.action === 'skip') {
    skipped += 1
    taggedNow.push({ ...row, domainNumber: decision.domainNumber })
    continue
  }
  if (decision.action === 'write' && decision.domainNumber != null) {
    try {
      await writeDomain(row.id, decision.domainNumber)
    } catch (error) {
      if (!isConditionalCheckFailed(error)) throw error
      failed += 1
      leftEmpty += 1
      taggedNow.push({ ...row, domainNumber: row.domainNumber })
      continue
    }
    written += 1
    taggedNow.push({ ...row, domainNumber: decision.domainNumber })
    continue
  }
  if (
    !dryRun &&
    row.domainNumber != null &&
    !alreadyTagged(row.cert, row.domainNumber)
  ) {
    try {
      await clearDomain(row.id)
    } catch (error) {
      if (!isConditionalCheckFailed(error)) throw error
      failed += 1
      leftEmpty += 1
      taggedNow.push({ ...row, domainNumber: row.domainNumber })
      continue
    }
  }
  if (dryRun && decision.domainNumber != null) {
    proposedWrites += 1
    taggedNow.push({ ...row, domainNumber: decision.domainNumber })
    continue
  }
  leftEmpty += 1
  taggedNow.push({
    ...row,
    domainNumber: decision.domainNumber,
  })
}

console.log(
  JSON.stringify({
    scanned: rows.length,
    skipped,
    written,
    proposedWrites,
    leftEmpty,
    failed,
    dryRun,
  }),
)

if (!dryRun) {
  const sample = [
    ...pickSpread(taggedNow, 'clf', 20),
    ...pickSpread(taggedNow, 'aif', 10),
    ...taggedNow.filter((row) => row.domainNumber == null),
  ].map((row) => ({
    id: row.id,
    cert: row.cert,
    domainNumber: row.domainNumber,
    stemExcerpt: row.stem.slice(0, 80),
  }))
  fs.writeFileSync('/tmp/bank-domain-spot-check.json', JSON.stringify(sample, null, 2))
}
