/**
 * Refresh official-doc snapshots for the next cohort question set.
 *
 *   npm run docs:refresh -- --dry-run
 *   AWS_PROFILE=codeplatoon npm run docs:refresh
 *
 * Page text is uploaded to s3://<study bucket>/doc-snapshots/<date>/<id>.txt
 * and expires 21 days after upload. The URL list in
 * question-banks/doc-sources.json stays in git. Redirects update that file.
 * A 404 marks the source missing. This script does not guess a replacement URL.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import {
  DOC_SNAPSHOT_TTL_DAYS,
  canonicalDocUrl,
  classifyDocFetch,
  htmlToText,
  markDocMissing,
  pageTitle,
  rememberMovedUrl,
  snapshotObjectKey,
  sourceIdForUrl,
  sourceUrlsFromNotes,
  type DocSource,
} from '../shared/docSnapshots.ts'

const ROOT = resolve(import.meta.dirname, '..')
const REGISTRY = resolve(ROOT, 'question-banks/doc-sources.json')
const MAX_CHARS = 500_000
const ACCOUNT = '388691194728'

function studyBucketName(): string {
  const outputs = JSON.parse(
    readFileSync(resolve(ROOT, 'amplify_outputs.json'), 'utf8'),
  ) as { storage?: { bucket_name?: string } }
  const bucket = outputs.storage?.bucket_name?.trim()
  if (!bucket) {
    throw new Error('amplify_outputs.json missing storage.bucket_name')
  }
  return bucket
}

type Registry = {
  ttlDays: number
  prefix: string
  sources: DocSource[]
}

function argOn(flag: string): boolean {
  return process.argv.includes(flag)
}

function loadManifestNotes(): string[] {
  const notes: string[] = []
  for (const cert of ['clf', 'aif']) {
    const path = resolve(ROOT, `question-banks/validated/${cert}/manifest.json`)
    const manifest = JSON.parse(readFileSync(path, 'utf8')) as {
      items?: Array<{ status?: string; notes?: string }>
    }
    for (const item of manifest.items ?? []) {
      if (item.status === 'valid' && item.notes) notes.push(item.notes)
    }
  }
  return notes
}

function loadRegistry(): Registry {
  try {
    return JSON.parse(readFileSync(REGISTRY, 'utf8')) as Registry
  } catch {
    return { ttlDays: DOC_SNAPSHOT_TTL_DAYS, prefix: 'doc-snapshots/', sources: [] }
  }
}

function mergeDiscovered(existing: DocSource[], urls: string[]): DocSource[] {
  const byUrl = new Map<string, DocSource>()
  for (const source of existing) {
    byUrl.set(canonicalDocUrl(source.url), source)
    for (const old of source.previousUrls) byUrl.set(canonicalDocUrl(old), source)
  }
  const next: DocSource[] = []
  const seen = new Set<string>()
  for (const url of urls) {
    const key = canonicalDocUrl(url)
    const found = byUrl.get(key)
    if (found) {
      if (seen.has(found.id)) continue
      seen.add(found.id)
      next.push(found)
      continue
    }
    const id = sourceIdForUrl(url)
    if (seen.has(id)) continue
    seen.add(id)
    next.push({ id, url: key, previousUrls: [], status: 'active' })
  }
  return next.sort((a, b) => a.id.localeCompare(b.id))
}

async function fetchDoc(url: string): Promise<{ status: number; finalUrl: string; html: string }> {
  const response = await fetch(url, {
    redirect: 'follow',
    headers: {
      'user-agent': 'aws-cert-study-doc-snapshot/1.0 (Code Platoon study aid)',
      accept: 'text/html,application/xhtml+xml',
    },
  })
  const html = response.ok ? await response.text() : ''
  return { status: response.status, finalUrl: response.url || url, html }
}

async function assertAccount(): Promise<void> {
  const { STSClient, GetCallerIdentityCommand } = await import('@aws-sdk/client-sts')
  const sts = new STSClient({ region: 'us-east-1' })
  const id = await sts.send(new GetCallerIdentityCommand({}))
  if (id.Account !== ACCOUNT) {
    throw new Error(`Refusing to write snapshots. Caller account is ${id.Account}, expected ${ACCOUNT}.`)
  }
}

async function main() {
  const dryRun = argOn('--dry-run')
  const registry = loadRegistry()
  const urls = sourceUrlsFromNotes(loadManifestNotes())
  registry.ttlDays = DOC_SNAPSHOT_TTL_DAYS
  registry.prefix = 'doc-snapshots/'
  registry.sources = mergeDiscovered(registry.sources, urls)
  const day = new Date().toISOString().slice(0, 10)
  const uploads: Array<{ key: string; body: string; source: DocSource }> = []

  for (const source of registry.sources) {
    if (source.status === 'missing' && !argOn('--retry-missing')) {
      console.log(`skip ${source.id} (${source.status})`)
      continue
    }
    let fetched: { status: number; finalUrl: string; html: string }
    try {
      fetched = await fetchDoc(source.url)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'fetch failed'
      source.status = 'missing'
      source.lastError = message
      console.log(`missing ${source.id} ${message}`)
      continue
    }
    const outcome = classifyDocFetch(source.url, fetched.status, fetched.finalUrl)
    if (outcome.kind === 'missing') {
      Object.assign(source, markDocMissing(source, outcome.status))
      console.log(`missing ${source.id} HTTP ${outcome.status}`)
      continue
    }
    const moved = rememberMovedUrl(source, outcome.url)
    Object.assign(source, moved)
    const text = htmlToText(fetched.html).slice(0, MAX_CHARS)
    source.title = pageTitle(text)
    const key = snapshotObjectKey(source.id, day)
    uploads.push({ key, body: text, source })
    console.log(`${outcome.kind} ${source.id} -> ${source.url}`)
  }

  writeFileSync(REGISTRY, `${JSON.stringify(registry, null, 2)}\n`)
  console.log(`registry ${registry.sources.length} sources, ${uploads.length} pages`)
  if (dryRun) {
    console.log('dry-run: no S3 upload')
    return
  }
  if (uploads.length === 0) return
  await assertAccount()
  const bucket = studyBucketName()
  const s3 = new S3Client({ region: 'us-east-1' })
  for (const upload of uploads) {
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: upload.key,
        Body: upload.body,
        ContentType: 'text/plain; charset=utf-8',
        Metadata: {
          'source-url': upload.source.url.slice(0, 1024),
          'source-id': upload.source.id,
          'fetched-on': day,
        },
      }),
    )
    console.log(`uploaded s3://${bucket}/${upload.key} (${upload.body.length} chars)`)
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
