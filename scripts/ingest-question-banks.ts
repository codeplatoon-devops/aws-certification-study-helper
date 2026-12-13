/**
 * Pull CCP/AIP CSVs from aico-instructor-resources into the gitignored
 * upstream folder, then optionally write DynamoDB items as pending_review.
 *
 *   node --experimental-strip-types scripts/ingest-question-banks.ts
 *   node --experimental-strip-types scripts/ingest-question-banks.ts --write --reset-reviews
 *
 * --write replaces every row and sets status back to pending_review.
 * It does nothing unless --reset-reviews is also present.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BatchWriteCommand, DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { parseBankRow, parseCsv, type BankCsvRow } from '../shared/questionBank.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const upstream = path.join(root, 'question-banks/upstream')
const repo = 'codeplatoon-devops/aico-instructor-resources'
const sourceRepo = 'https://github.com/codeplatoon-devops/aico-instructor-resources'

function gh(args: string[]): string {
  return execFileSync('gh', args, { encoding: 'utf8' })
}

function downloadFile(remotePath: string, dest: string) {
  const payload = JSON.parse(
    gh(['api', `repos/${repo}/contents/${remotePath}`]),
  ) as { content?: string; encoding?: string }
  if (!payload.content || payload.encoding !== 'base64') {
    throw new Error(`No file content for ${remotePath}`)
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(dest, Buffer.from(payload.content, 'base64'))
}

function fetchUpstream() {
  const clfDir = path.join(upstream, 'clf')
  const aifDir = path.join(upstream, 'aif')
  fs.mkdirSync(clfDir, { recursive: true })
  fs.mkdirSync(aifDir, { recursive: true })
  const listing = JSON.parse(
    gh(['api', `repos/${repo}/contents/resources/ccp-questions`]),
  ) as { name: string; type: string }[]
  for (const entry of listing) {
    if (entry.type === 'file' && entry.name.endsWith('.csv')) {
      downloadFile(
        `resources/ccp-questions/${entry.name}`,
        path.join(clfDir, entry.name),
      )
    }
  }
  downloadFile('resources/aip-questions/aip.csv', path.join(aifDir, 'aip.csv'))
}

type SeedItem = {
  id: string
  cert: 'clf' | 'aif'
  sourceFile: string
  questionNumber: number
  stem: string
  optionsJson: string
  correctIndexesJson: string
  multiSelect: boolean
  explanationsJson: string
  tagsJson: string
  status: 'pending_review'
  sourceRepo: string
  sourceCommit: string
}

function collect(cert: 'clf' | 'aif', dir: string, sourceCommit: string) {
  const items: SeedItem[] = []
  let failed = 0
  if (!fs.existsSync(dir)) return { items, failed }
  for (const name of fs.readdirSync(dir).filter((file) => file.endsWith('.csv'))) {
    const text = fs.readFileSync(path.join(dir, name), 'utf8')
    const { rows } = parseCsv(text)
    for (const row of rows) {
      const parsed = parseBankRow(row as BankCsvRow)
      if (!parsed.ok) {
        failed += 1
        continue
      }
      const question = parsed.question
      items.push({
        id: `${cert}:${name}:${question.questionNumber}`,
        cert,
        sourceFile: name,
        questionNumber: question.questionNumber,
        stem: question.stem,
        optionsJson: JSON.stringify(question.options),
        correctIndexesJson: JSON.stringify(question.correctIndexes),
        multiSelect: question.multiSelect,
        explanationsJson: JSON.stringify(question.explanations),
        tagsJson: JSON.stringify(question.tags),
        status: 'pending_review',
        sourceRepo,
        sourceCommit,
      })
    }
  }
  return { items, failed }
}

async function writeItems(tableName: string, items: SeedItem[]) {
  const client = DynamoDBDocumentClient.from(
    new DynamoDBClient({ region: process.env.AWS_REGION || 'us-east-1' }),
  )
  const now = new Date().toISOString()
  for (let i = 0; i < items.length; i += 25) {
    const chunk = items.slice(i, i + 25)
    let pending = chunk.map((item) => ({
      PutRequest: {
        Item: {
          ...item,
          __typename: 'BankItem',
          createdAt: now,
          updatedAt: now,
        },
      },
    }))
    for (let attempt = 0; attempt < 5 && pending.length; attempt += 1) {
      const result = await client.send(
        new BatchWriteCommand({
          RequestItems: { [tableName]: pending },
        }),
      )
      pending = (result.UnprocessedItems?.[tableName] ?? []) as typeof pending
    }
    if (pending.length) {
      throw new Error(`DynamoDB left ${pending.length} items unprocessed`)
    }
  }
}

const sourceCommit = gh([
  'api',
  `repos/${repo}/commits/main`,
  '--jq',
  '.sha',
]).trim()

if (!process.argv.includes('--no-fetch')) fetchUpstream()
const clf = collect('clf', path.join(upstream, 'clf'), sourceCommit)
const aif = collect('aif', path.join(upstream, 'aif'), sourceCommit)
const items = [...clf.items, ...aif.items]
console.log(
  JSON.stringify({
    sourceCommit,
    clf: clf.items.length,
    aif: aif.items.length,
    failed: clf.failed + aif.failed,
    multiSelect: items.filter((item) => item.multiSelect).length,
  }),
)

if (process.argv.includes('--write')) {
  if (!process.argv.includes('--reset-reviews')) {
    throw new Error(
      'Refusing --write. It sets every bank item back to pending_review. Pass --reset-reviews to do that on purpose.',
    )
  }
  const table = process.env.BANK_ITEM_TABLE_NAME?.trim()
  if (!table) throw new Error('Set BANK_ITEM_TABLE_NAME')
  await writeItems(table, items)
  console.log(`wrote ${items.length} pending_review items`)
}
