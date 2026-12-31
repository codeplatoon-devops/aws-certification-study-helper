/**
 * Pull CCP/AIP CSVs from aico-instructor-resources into the gitignored
 * upstream folder, and/or ingest reviewed contributor CSVs from incoming/.
 * Optionally write DynamoDB BankItem rows.
 *
 * Upstream (default when --incoming is not passed):
 *   node --experimental-strip-types scripts/ingest-question-banks.ts
 *   node --experimental-strip-types scripts/ingest-question-banks.ts --write --reset-reviews
 *
 * --write --reset-reviews replaces every upstream row and sets status pending_review.
 *
 * Incoming additive upsert (preserves existing valid review metadata). While a
 * CSV question is unchanged, upsert also keeps staff repairs, quarantine,
 * student reports, and miss stats. Reviewed rows from before that tracking
 * whose options or key differ are skipped and listed. Pass --overwrite-reviewed
 * to replace them with the CSV content. Retired rows are never rewritten, and
 * needs_edit rows keep that status until their CSV content changes.
 *   node --experimental-strip-types scripts/ingest-question-banks.ts --incoming --status
 *   node --experimental-strip-types scripts/ingest-question-banks.ts --incoming --dry-run
 *   node --experimental-strip-types scripts/ingest-question-banks.ts --incoming --write --upsert \
 *     --status-from-manifest
 *
 * Requires BANK_ITEM_TABLE_NAME for --write. Uses AWS_PROFILE / default chain.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BatchGetCommand, BatchWriteCommand, DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  DEFAULT_SOURCE_REPO,
  type ExistingBankSnapshot,
  type IngestSeedItem,
  certFromCollectDirectory,
  inferCertFromPath,
  isAmbiguousReviewedRow,
  isRetiredRow,
  loadManifestIngestMaps,
  EXISTING_BANK_PROJECTION,
  mergeUpsertItem,
  rowToSeedItem,
} from '../shared/bankIngest.ts'
import {
  defaultRegistryPath,
  loadPermanentNumberRegistry,
  savePermanentNumberRegistry,
} from '../shared/permanentNumberRegistry.ts'
import { parseCsv, type BankCsvRow, type BankItemStatus } from '../shared/questionBank.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const upstream = path.join(root, 'question-banks/upstream')
const incomingRoot = path.join(root, 'question-banks/incoming')
const repo = 'codeplatoon-devops/aico-instructor-resources'
const upstreamSourceRepo =
  'https://github.com/codeplatoon-devops/aico-instructor-resources'

const argv = new Set(process.argv.slice(2))
const wantsIncoming = argv.has('--incoming')
const dryRun = argv.has('--dry-run')
const statusOnly = argv.has('--status')
const write = argv.has('--write')
const resetReviews = argv.has('--reset-reviews')
const upsert = argv.has('--upsert')
const overwriteReviewed = argv.has('--overwrite-reviewed')
const statusFromManifest = argv.has('--status-from-manifest')
const defaultIncomingStatusArg = (() => {
  const idx = process.argv.indexOf('--default-status')
  if (idx < 0) return undefined
  return process.argv[idx + 1]?.trim() as BankItemStatus | undefined
})()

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

function walkCsv(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name)
    const st = fs.statSync(full)
    if (st.isDirectory()) walkCsv(full, out)
    else if (name.endsWith('.csv')) out.push(full)
  }
  return out
}

function gitSourceCommit(): string {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
    }).trim()
  } catch {
    return 'local'
  }
}

function loadManifestMaps(cert: 'clf' | 'aif') {
  const manifestPath = path.join(root, 'question-banks/validated', cert, 'manifest.json')
  if (!fs.existsSync(manifestPath)) {
    return loadManifestIngestMaps({ items: [] })
  }
  return loadManifestIngestMaps(JSON.parse(fs.readFileSync(manifestPath, 'utf8')))
}

type CollectResult = { items: IngestSeedItem[]; failed: number; files: number }

const permanentRegistryPath = defaultRegistryPath(root)
const permanentRegistry = loadPermanentNumberRegistry(permanentRegistryPath)
let permanentRegistryMutated = false

function collectFromDir(
  dir: string,
  mode: 'upstream' | 'incoming',
  upstreamCommit: string,
): CollectResult {
  const items: IngestSeedItem[] = []
  let failed = 0
  const files = walkCsv(dir)
  const clfManifest = loadManifestMaps('clf')
  const aifManifest = loadManifestMaps('aif')

  for (const filePath of files) {
    const fileName = path.basename(filePath)
    const text = fs.readFileSync(filePath, 'utf8')
    const { rows } = parseCsv(text)
    const inferred = inferCertFromPath(filePath, fileName)
    const defaultStatus: BankItemStatus =
      mode === 'upstream'
        ? 'pending_review'
        : defaultIncomingStatusArg ?? 'pending_review'

    for (const row of rows) {
      const rowCert =
        (row.cert?.trim().toLowerCase() === 'aif'
          ? 'aif'
          : row.cert?.trim().toLowerCase() === 'clf'
            ? 'clf'
            : null) ??
        inferred ??
        certFromCollectDirectory(dir)

      if (!rowCert) {
        failed += 1
        continue
      }

      const manifestMaps = rowCert === 'aif' ? aifManifest : clfManifest

      const built = rowToSeedItem(row as BankCsvRow, {
        permanentRegistry,
        cert: rowCert,
        sourceFile: fileName,
        sourceRepo: mode === 'upstream' ? upstreamSourceRepo : DEFAULT_SOURCE_REPO,
        sourceCommit: mode === 'upstream' ? upstreamCommit : gitSourceCommit(),
        defaultStatus,
        manifest: statusFromManifest ? manifestMaps : undefined,
        allocateMissingPermanent: mode === 'upstream' || !statusFromManifest,
        onRegistryMutated: () => {
          permanentRegistryMutated = true
        },
      })
      if (!built.ok) {
        failed += 1
        continue
      }
      items.push(built.item)
    }
  }
  return { items, failed, files: files.length }
}

async function loadExisting(
  client: DynamoDBDocumentClient,
  tableName: string,
  ids: string[],
): Promise<Map<string, ExistingBankSnapshot>> {
  const out = new Map<string, ExistingBankSnapshot>()
  for (let i = 0; i < ids.length; i += 100) {
    let batchRequest: {
      Keys: Array<{ id: string }>
      ProjectionExpression: string
      ExpressionAttributeNames: Record<string, string>
    } = {
      Keys: ids.slice(i, i + 100).map((id) => ({ id })),
      ProjectionExpression: EXISTING_BANK_PROJECTION,
      ExpressionAttributeNames: { '#st': 'status' },
    }
    for (let attempt = 0; attempt < 5 && batchRequest.Keys.length > 0; attempt += 1) {
      const result = await client.send(
        new BatchGetCommand({
          RequestItems: { [tableName]: batchRequest },
        }),
      )
      for (const item of result.Responses?.[tableName] ?? []) {
        const row = item as ExistingBankSnapshot
        if (row.id) out.set(row.id, row)
      }
      const unprocessed = result.UnprocessedKeys?.[tableName]
      if (!unprocessed?.Keys?.length) {
        batchRequest = { ...batchRequest, Keys: [] }
        break
      }
      batchRequest = {
        ...batchRequest,
        Keys: unprocessed.Keys as Array<{ id: string }>,
      }
      await new Promise((resolve) => setTimeout(resolve, 50 * (attempt + 1)))
    }
    if (batchRequest.Keys.length > 0) {
      throw new Error(
        `BatchGet left ${batchRequest.Keys.length} BankItem id(s) unprocessed`,
      )
    }
  }
  return out
}

async function writeItems(
  tableName: string,
  items: IngestSeedItem[],
  mode: 'reset-reviews' | 'upsert',
) {
  const client = DynamoDBDocumentClient.from(
    new DynamoDBClient({ region: process.env.AWS_REGION || 'us-east-1' }),
  )
  const existing =
    mode === 'upsert'
      ? await loadExisting(
          client,
          tableName,
          items.map((item) => item.id),
        )
      : new Map<string, ExistingBankSnapshot>()

  const now = new Date().toISOString()
  const retired =
    mode === 'upsert'
      ? items.filter((item) => isRetiredRow(existing.get(item.id)))
      : []
  if (retired.length > 0) {
    console.warn(`left ${retired.length} retired item(s) untouched:`)
    for (const item of retired) console.warn(`  ${item.id}`)
  }
  const held =
    mode === 'upsert' && !overwriteReviewed
      ? items.filter(
          (item) =>
            !isRetiredRow(existing.get(item.id)) &&
            isAmbiguousReviewedRow(item, existing.get(item.id)),
        )
      : []
  const heldIds = new Set([...retired, ...held].map((item) => item.id))
  if (held.length > 0) {
    console.warn(
      `skipped ${held.length} reviewed item(s) whose stored options or key differ from the CSV. ` +
        'Rerun with --overwrite-reviewed to replace them:',
    )
    for (const item of held) console.warn(`  ${item.id}`)
  }
  const merged = items
    .filter((item) => !heldIds.has(item.id))
    .map((item) => {
      const row = mergeUpsertItem(item, existing.get(item.id), mode)
      if (row.status === 'needs_edit' && item.status !== 'needs_edit') {
        console.warn(`kept needs_edit on unchanged item ${item.id}`)
      }
      return row
    })

  for (let i = 0; i < merged.length; i += 25) {
    const chunk = merged.slice(i, i + 25)
    let pending = chunk.map((item) => {
      const { allowExistingValidPreserve: _preserve, ...bankFields } = item
      const row: Record<string, unknown> = {
        ...bankFields,
        __typename: 'BankItem',
        createdAt: item.createdAt ?? now,
        updatedAt: now,
      }
      for (const key of Object.keys(row)) {
        if (row[key] === undefined) delete row[key]
      }
      return { PutRequest: { Item: row } }
    })
    for (let attempt = 0; attempt < 5 && pending.length; attempt += 1) {
      const result = await client.send(
        new BatchWriteCommand({
          RequestItems: { [tableName]: pending },
        }),
      )
      pending = (result.UnprocessedItems?.[tableName] ?? []) as typeof pending
      if (pending.length) {
        await new Promise((resolve) => setTimeout(resolve, 50 * 2 ** attempt))
      }
    }
    if (pending.length) {
      throw new Error(`DynamoDB left ${pending.length} items unprocessed`)
    }
  }
  return merged.length
}

function summarize(label: string, result: CollectResult) {
  const byCert = { clf: 0, aif: 0 }
  const byStatus: Record<string, number> = {}
  const byDomain: Record<string, number> = {}
  for (const item of result.items) {
    byCert[item.cert] += 1
    byStatus[item.status] = (byStatus[item.status] ?? 0) + 1
    const key = item.domainNumber == null ? 'untagged' : `d${item.domainNumber}`
    byDomain[key] = (byDomain[key] ?? 0) + 1
  }
  return {
    label,
    files: result.files,
    rows: result.items.length,
    failed: result.failed,
    byCert,
    byStatus,
    byDomain,
    multiSelect: result.items.filter((item) => item.multiSelect).length,
  }
}

let upstreamCommit = 'skipped'
if (!wantsIncoming && !argv.has('--no-fetch')) {
  try {
    upstreamCommit = gh([
      'api',
      `repos/${repo}/commits/main`,
      '--jq',
      '.sha',
    ]).trim()
    fetchUpstream()
  } catch (error) {
    console.warn(
      JSON.stringify({
        upstreamFetch: 'failed',
        message: error instanceof Error ? error.message : String(error),
      }),
    )
    if (!argv.has('--no-fetch')) upstreamCommit = 'fetch-failed'
  }
}

const upstreamClf = wantsIncoming
  ? { items: [], failed: 0, files: 0 }
  : collectFromDir(path.join(upstream, 'clf'), 'upstream', upstreamCommit)
const upstreamAif = wantsIncoming
  ? { items: [], failed: 0, files: 0 }
  : collectFromDir(path.join(upstream, 'aif'), 'upstream', upstreamCommit)
const incoming = wantsIncoming
  ? collectFromDir(incomingRoot, 'incoming', gitSourceCommit())
  : { items: [], failed: 0, files: 0 }

const upstreamItems = [...upstreamClf.items, ...upstreamAif.items]
const items = wantsIncoming ? incoming.items : upstreamItems

const report = {
  sourceCommit: upstreamCommit,
  mode: wantsIncoming ? 'incoming' : 'upstream',
  upstream: summarize('upstream', {
    items: upstreamItems,
    failed: upstreamClf.failed + upstreamAif.failed,
    files: upstreamClf.files + upstreamAif.files,
  }),
  incoming: wantsIncoming
    ? summarize('incoming', incoming)
    : { label: 'incoming', files: 0, rows: 0, failed: 0 },
  dryRun,
}
console.log(JSON.stringify(report, null, 2))

if (statusOnly && !write) {
  process.exit(0)
}

if (write) {
  if (wantsIncoming) {
    if (!upsert) {
      throw new Error(
        'Incoming ingest requires --write --upsert so existing valid rows are not reset to pending_review.',
      )
    }
  } else if (!resetReviews) {
    throw new Error(
      'Refusing upstream --write without --reset-reviews (sets every upstream row to pending_review).',
    )
  }
  if (dryRun) {
    if (permanentRegistryMutated) {
      console.warn(
        'dry-run: would update permanent-number-registry.json immediately before DynamoDB write',
      )
    }
    console.log(`dry-run: would write ${items.length} item(s)`)
    process.exit(0)
  }
  const table = process.env.BANK_ITEM_TABLE_NAME?.trim()
  if (!table) throw new Error('Set BANK_ITEM_TABLE_NAME')
  const mode = wantsIncoming ? 'upsert' : 'reset-reviews'
  // Persist new cites before chunked writes so a partial BatchWrite cannot reuse numbers.
  if (permanentRegistryMutated) {
    permanentRegistry.generatedAt = new Date().toISOString()
    savePermanentNumberRegistry(permanentRegistryPath, permanentRegistry)
    console.log(`updated ${path.relative(root, permanentRegistryPath)}`)
  }
  const written = await writeItems(table, items, mode)
  console.log(`wrote ${written} item(s) (${mode})`)
}
