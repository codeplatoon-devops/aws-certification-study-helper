#!/usr/bin/env node
/**
 * Upload local course-context text into the shared class library
 * (ClassMaterial + ClassChunk + class-library/ S3), readable by all
 * signed-in classmates. Attempts/tutor/flashcards stay per-user.
 *
 * Requires:
 *   - amplify_outputs.json (from the Foxtrot Amplify backend)
 *   - AWS_PROFILE=codeplatoon (IAM). CLASS_LIBRARY_OWNER_ID is the identity-id
 *     folder under class-library/.
 *
 * Usage:
 *   AWS_PROFILE=codeplatoon CLASS_LIBRARY_OWNER_ID=... node scripts/upload-course-context.mjs
 *   node scripts/upload-course-context.mjs --dry-run
 *   node scripts/upload-course-context.mjs --chapters-only
 *   node scripts/upload-course-context.mjs --sync-class-chunks   # legacy DynamoDB ClassChunk copy (opt-in)
 *   node scripts/upload-course-context.mjs --embeddings-only --sync-class-chunks
 *
 * Retrieval no longer reads ClassChunk: the full-course vector index is
 * published separately with `AWS_PROFILE=steve npm run rag:upload`.
 *   node scripts/upload-course-context.mjs --index-files
 *   node scripts/upload-course-context.mjs --personal   # legacy private path (not shared)
 *   node scripts/upload-course-context.mjs --schedule-only
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import {
  deleteItem,
  putItem,
  putObject,
  resolveTable,
  scanAll,
} from './awsAdmin.mjs'

const ROOT = process.cwd()
const OUT_DIR = path.join(ROOT, 'course-context')
const MANIFEST = path.join(OUT_DIR, 'manifest.jsonl')
const BY_CHAPTER = path.join(OUT_DIR, 'by-chapter')
const EMBEDDINGS_FILE = path.join(OUT_DIR, 'embeddings', 'chunks.jsonl')
const SCHEDULE_FILE = path.join(OUT_DIR, 'schedule', 'cycle-17.json')
const SCHEDULE_FILENAME = 'schedule/cycle-17.json'
const MAX_DYNAMO_CHARS = 80_000
const CHUNK_BATCH = 25

function parseArgs(argv) {
  return {
    dryRun: argv.includes('--dry-run'),
    chaptersOnly: argv.includes('--chapters-only'),
    indexFiles: argv.includes('--index-files'),
    syncClassChunks: argv.includes('--sync-class-chunks'),
    embeddingsOnly: argv.includes('--embeddings-only'),
    scheduleOnly: argv.includes('--schedule-only'),
    personal: argv.includes('--personal'),
    limit: (() => {
      const i = argv.indexOf('--limit')
      return i >= 0 ? Number(argv[i + 1]) : Infinity
    })(),
  }
}

async function loadOutputs() {
  const raw = await fs.readFile(path.join(ROOT, 'amplify_outputs.json'), 'utf8')
  return JSON.parse(raw)
}

async function readManifest() {
  const raw = await fs.readFile(MANIFEST, 'utf8')
  return raw
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter((r) => r.status === 'ok' || r.status === 'ok-partial')
}

function stripHeader(body) {
  return body.replace(/^---[\s\S]*?---\n*/, '')
}

function libraryRoot(personal, identityId) {
  return personal
    ? `private/materials/${identityId}`
    : `class-library/${identityId}`
}

async function listAllModel(client, modelName) {
  return client.models[modelName].list()
}

async function putEmbeddingsBackup(outputs, _session, s3Key, raw) {
  const bucket = outputs?.storage?.bucket_name
  if (!bucket) throw new Error('amplify_outputs.json missing storage.bucket_name')
  await putObject(bucket, s3Key, Buffer.from(raw, 'utf8'), 'application/x-ndjson; charset=utf-8')
  return s3Key
}

async function iamClient() {
  const models = ['Material', 'ClassMaterial', 'CourseChunk', 'ClassChunk']
  const tables = {}
  for (const name of models) tables[name] = await resolveTable(name)
  return {
    models: Object.fromEntries(
      models.map((name) => [
        name,
        {
          list: async () => scanAll(tables[name]),
          create: async (item) => {
            await putItem(tables[name], { __typename: name, ...item })
            return {}
          },
          update: async (item) => {
            await putItem(tables[name], { __typename: name, ...item })
            return {}
          },
          delete: async ({ id }) => {
            await deleteItem(tables[name], id)
            return {}
          },
        },
      ]),
    ),
  }
}

async function upsertScheduleMaterial(client, root, args) {
  let raw
  try {
    raw = await fs.readFile(SCHEDULE_FILE, 'utf8')
  } catch {
    console.warn(`No ${SCHEDULE_FILE} — skip schedule upload (run parse-cycle-schedule.mjs).`)
    return { uploaded: 0, indexed: 0 }
  }

  const s3Key = `${root}/course-pack/${SCHEDULE_FILENAME}`
  if (args.dryRun) {
    console.log(`DRY schedule → ${s3Key} (${raw.length} chars)`)
    return { uploaded: 1, indexed: 1 }
  }

  const outputs = await loadOutputs()
  await putObject(
    outputs.storage.bucket_name,
    s3Key,
    raw,
    'application/json; charset=utf-8',
  )

  const existing = await listAllModel(client, args.personal ? 'Material' : 'ClassMaterial')
  const materialModel = args.personal ? 'Material' : 'ClassMaterial'
  const prior = existing.filter((m) => m.filename === SCHEDULE_FILENAME)
  for (const old of prior) {
    await client.models[materialModel].delete({ id: old.id })
  }

  const truncated =
    raw.length > MAX_DYNAMO_CHARS
      ? `${raw.slice(0, MAX_DYNAMO_CHARS)}\n\n[Truncated; full JSON in S3]`
      : raw
  const { errors } = await client.models[materialModel].create({
    filename: SCHEDULE_FILENAME,
    contentType: 'application/json',
    sizeBytes: Buffer.byteLength(raw, 'utf8'),
    s3Key,
    extractedText: truncated,
    extractStatus: 'ready',
    uploadedAt: new Date().toISOString(),
  })
  if (errors?.length) {
    console.error(`${materialModel} schedule create failed`, errors)
    return { uploaded: 1, indexed: 0 }
  }
  console.log(`Schedule indexed → ${SCHEDULE_FILENAME}`)
  return { uploaded: 1, indexed: 1 }
}

async function syncCourseChunks(client, outputs, session, identityId, args) {
  const materialModel = args.personal ? 'CourseChunk' : 'ClassChunk'
  let raw
  try {
    raw = await fs.readFile(EMBEDDINGS_FILE, 'utf8')
  } catch {
    console.warn(
      `No ${EMBEDDINGS_FILE} — skip ${materialModel} sync (run npm run embed:course first).`,
    )
    return { uploaded: 0, created: 0, deleted: 0 }
  }

  const rows = raw
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter((r) => Array.isArray(r.embedding) && r.text && r.chunkKey)

  const root = libraryRoot(args.personal, identityId)
  const s3Key = `${root}/course-pack/embeddings/chunks.jsonl`

  if (args.dryRun) {
    console.log(`DRY embeddings → ${s3Key} (${rows.length} chunks → ${materialModel})`)
    return { uploaded: 1, created: rows.length, deleted: 0 }
  }

  const putKey = await putEmbeddingsBackup(outputs, session, s3Key, raw)
  console.log(`Embeddings backup → s3://${outputs.storage.bucket_name}/${putKey}`)

  const existing = await listAllModel(client, materialModel)
  const byKey = new Map(existing.map((c) => [c.chunkKey, c]))
  const wanted = new Set(rows.map((r) => r.chunkKey))

  let deleted = 0
  for (const old of existing) {
    if (!wanted.has(old.chunkKey)) {
      const { errors } = await client.models[materialModel].delete({ id: old.id })
      if (!errors?.length) deleted += 1
    }
  }

  let created = 0
  let updated = 0
  for (let i = 0; i < rows.length; i += CHUNK_BATCH) {
    const batch = rows.slice(i, i + CHUNK_BATCH)
    await Promise.all(
      batch.map(async (row) => {
        const embeddingJson = JSON.stringify(row.embedding)
        const prev = byKey.get(row.chunkKey)
        if (prev) {
          const { errors } = await client.models[materialModel].update({
            id: prev.id,
            chapter: String(row.chapter),
            source: String(row.source),
            tier: row.tier ? String(row.tier) : null,
            text: String(row.text).slice(0, MAX_DYNAMO_CHARS),
            embeddingJson,
            charStart: row.charStart ?? null,
            charEnd: row.charEnd ?? null,
            chunkKey: row.chunkKey,
          })
          if (!errors?.length) updated += 1
        } else {
          const { errors } = await client.models[materialModel].create({
            chapter: String(row.chapter),
            source: String(row.source),
            tier: row.tier ? String(row.tier) : null,
            text: String(row.text).slice(0, MAX_DYNAMO_CHARS),
            embeddingJson,
            charStart: row.charStart ?? null,
            charEnd: row.charEnd ?? null,
            chunkKey: row.chunkKey,
          })
          if (!errors?.length) created += 1
          else console.error(`${materialModel} create failed ${row.chunkKey}`, errors)
        }
      }),
    )
    if ((i + CHUNK_BATCH) % 100 < CHUNK_BATCH || i + CHUNK_BATCH >= rows.length) {
      console.log(
        `  ${materialModel} progress ${Math.min(i + CHUNK_BATCH, rows.length)}/${rows.length}`,
      )
    }
  }

  console.log(
    `Embeddings: S3 ok; ${materialModel} created=${created} updated=${updated} deleted=${deleted}`,
  )
  return { uploaded: 1, created: created + updated, deleted }
}

async function main() {
  const args = parseArgs(process.argv)
  const identityId = args.dryRun
    ? 'dry-run-identity'
    : process.env.CLASS_LIBRARY_OWNER_ID?.trim()
  if (!identityId) {
    throw new Error('Set CLASS_LIBRARY_OWNER_ID to the class-library identity folder')
  }

  const outputs = await loadOutputs()
  const dryModels = ['Material', 'ClassMaterial', 'CourseChunk', 'ClassChunk']
  const client = args.dryRun
    ? {
        models: Object.fromEntries(
          dryModels.map((name) => [
            name,
            {
              list: async () => [],
              create: async () => ({}),
              update: async () => ({}),
              delete: async () => ({}),
            },
          ]),
        ),
      }
    : await iamClient()
  const session = { identityId }

  const root = libraryRoot(args.personal, identityId)
  const materialModel = args.personal ? 'Material' : 'ClassMaterial'
  console.log(
    args.personal
      ? 'Mode: personal (private, not shared with classmates)'
      : 'Mode: class library (shared read for all signed-in classmates)',
  )

  if (args.scheduleOnly) {
    const sched = await upsertScheduleMaterial(client, root, args)
    console.log(
      `Done (schedule-only). Uploaded ${sched.uploaded}, indexed ${sched.indexed}.`,
    )
    return
  }

  const uploads = []
  if (!args.embeddingsOnly) {
    if (!args.chaptersOnly) {
      const rows = await readManifest()
      for (const row of rows.slice(0, args.limit)) {
        uploads.push({
          label: row.source,
          localPath: row.outPath,
          s3Key: `${root}/course-pack/by-file/${path.basename(row.outPath)}`,
          contentType: 'text/plain; charset=utf-8',
          indexMaterial: args.indexFiles,
        })
      }
    }

    const chapterFiles = (await fs.readdir(BY_CHAPTER))
      .filter((n) => n.endsWith('.md'))
      .sort()
    for (const name of chapterFiles) {
      uploads.push({
        label: name,
        localPath: path.join(BY_CHAPTER, name),
        s3Key: `${root}/course-pack/by-chapter/${name}`,
        contentType: 'text/markdown; charset=utf-8',
        indexMaterial: true,
      })
    }
  }

  const indexCount = uploads.filter((u) => u.indexMaterial).length
  console.log(
    args.embeddingsOnly
      ? 'Skipping text upload (--embeddings-only)…'
      : `Uploading ${uploads.length} text artifacts (${indexCount} ${materialModel} rows)…`,
  )
  let uploaded = 0
  let indexed = 0
  for (const item of uploads) {
    const body = await fs.readFile(item.localPath, 'utf8')
    const text = stripHeader(body)
    const truncated =
      text.length > MAX_DYNAMO_CHARS
        ? `${text.slice(0, MAX_DYNAMO_CHARS)}\n\n[Truncated for index; full text in S3]`
        : text

    if (args.dryRun) {
      console.log(
        `DRY ${item.s3Key} (${text.length} chars)${item.indexMaterial ? ` [${materialModel}]` : ''}`,
      )
      uploaded += 1
      if (item.indexMaterial) indexed += 1
      continue
    }

    await putObject(outputs.storage.bucket_name, item.s3Key, body, item.contentType)
    uploaded += 1

    if (item.indexMaterial) {
      const { errors } = await client.models[materialModel].create({
        filename: item.label,
        contentType: item.contentType,
        sizeBytes: Buffer.byteLength(body, 'utf8'),
        s3Key: item.s3Key,
        extractedText: truncated,
        extractStatus: 'ready',
        uploadedAt: new Date().toISOString(),
      })
      if (errors?.length) {
        console.error(`${materialModel} create failed for ${item.label}`, errors)
      } else {
        indexed += 1
      }
    }

    if (uploaded % 25 === 0) {
      console.log(`  ${uploaded}/${uploads.length} uploaded, ${indexed} indexed`)
    }
  }

  if (args.syncClassChunks) {
    await syncCourseChunks(client, outputs, session, identityId, args)
  } else {
    console.log(
      'Skipping legacy ClassChunk sync (retrieval uses the S3 rag-index; publish it with `npm run rag:upload`).',
    )
  }

  const sched = await upsertScheduleMaterial(client, root, args)
  uploaded += sched.uploaded
  indexed += sched.indexed

  console.log(
    `Done. Uploaded ${uploaded} to S3, indexed ${indexed} ${materialModel} rows.`,
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
