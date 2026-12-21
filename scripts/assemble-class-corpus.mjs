#!/usr/bin/env node
/**
 * Assemble the gitignored Foxtrot class corpus under study-materials/.
 * Does not commit lesson bodies. Does not ingest answer keys.
 *
 *   AWS_PROFILE=codeplatoon node scripts/assemble-class-corpus.mjs
 *   node scripts/assemble-class-corpus.mjs --aico-root "/Users/stephenmckitrick/AICO Foxtrot/aico" --sha fddacbe31eb81409addc1304714c802f8a224c83
 *
 * Sources:
 *   - current official doc snapshot text from s3://<bucket>/doc-snapshots/<latest>/
 *   - shared/officialKnowledge.json facts
 *   - Week 05/06 lesson markdown + week/day README from a pinned CodePlatoon/aico main SHA
 */
import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { GetObjectCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3'
import { isExcludedPath, matchesAllowlist } from './lib/coursePackAllowlist.mjs'
import {
  expectedSnapshotFileNames,
  selectCompleteSnapshotPrefix,
} from './lib/classCorpusGuards.mjs'

const execFileAsync = promisify(execFile)
const ROOT = process.cwd()
const OUT = path.join(ROOT, 'study-materials')
const STAGING = path.join(ROOT, 'study-materials.assembling')
const DEFAULT_AICO = '/Users/stephenmckitrick/AICO Foxtrot/aico'
const WEEK_PREFIXES = [
  {
    dest: 'week05',
    gitPrefix: 'Module01-Systems/Week05-Cert_Prep_and_Assessment_1',
  },
  {
    dest: 'week06',
    gitPrefix: 'Module02-IaC/Week06-Cert_Prep_and_IntroToAI',
  },
]

function parseArgs(argv) {
  const get = (flag, fallback) => {
    const i = argv.indexOf(flag)
    return i >= 0 ? String(argv[i + 1] || '').trim() : fallback
  }
  return {
    aicoRoot: get('--aico-root', process.env.AICO_ROOT || DEFAULT_AICO),
    sha: get('--sha', process.env.AICO_SHA || ''),
    allowlistPath: path.join(ROOT, 'scripts/class-corpus-allowlist.json'),
  }
}

async function git(aicoRoot, args) {
  const { stdout } = await execFileAsync('git', ['-C', aicoRoot, ...args], {
    maxBuffer: 20 * 1024 * 1024,
  })
  return stdout
}

async function pinMainSha(aicoRoot, requested) {
  await git(aicoRoot, ['fetch', 'origin', 'main'])
  const mainSha = (await git(aicoRoot, ['rev-parse', 'origin/main'])).trim()
  if (!requested) return mainSha
  const resolved = (await git(aicoRoot, ['rev-parse', requested])).trim()
  const mergeBase = (await git(aicoRoot, ['merge-base', resolved, 'origin/main'])).trim()
  if (mergeBase !== resolved) {
    throw new Error(
      `Refusing SHA ${requested}: it is not on origin/main (${mainSha}). Pin main, not a feature branch.`,
    )
  }
  return resolved
}

function weekRelAllowed(gitPath, gitPrefix) {
  const rel = gitPath.slice(gitPrefix.length + 1)
  if (!rel.endsWith('.md')) return false
  if (isExcludedPath(rel) || isExcludedPath(gitPath)) return false
  const base = path.posix.basename(rel)
  const inLessons = rel.includes('/lessons/')
  const isReadme = /^README\.md$/i.test(base)
  if (inLessons) return true
  if (isReadme && !rel.includes('/labs/') && !rel.includes('/Resources/')) return true
  return false
}

async function writeFileEnsured(filePath, body) {
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  await fs.writeFile(filePath, body)
}

async function listPrefixTxt(s3, bucket, prefix) {
  const objects = []
  let token
  do {
    const page = await s3.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ContinuationToken: token,
      }),
    )
    for (const obj of page.Contents || []) {
      if (obj.Key && obj.Key.endsWith('.txt')) objects.push(obj)
    }
    token = page.IsTruncated ? page.NextContinuationToken : undefined
  } while (token)
  return objects
}

async function downloadSnapshots(bucket, destRoot) {
  const s3 = new S3Client({ region: process.env.AWS_REGION || 'us-east-1' })
  const listed = await s3.send(
    new ListObjectsV2Command({
      Bucket: bucket,
      Prefix: 'doc-snapshots/',
      Delimiter: '/',
    }),
  )
  const prefixes = (listed.CommonPrefixes || [])
    .map((p) => p.Prefix)
    .filter(Boolean)
    .sort()
  if (prefixes.length === 0) {
    throw new Error('No doc-snapshots/<date>/ prefix found. Run npm run docs:refresh first.')
  }

  const registry = JSON.parse(
    await fs.readFile(path.join(ROOT, 'question-banks/doc-sources.json'), 'utf8'),
  )
  const expected = expectedSnapshotFileNames(registry.sources)
  const filesByPrefix = new Map()
  const objectsByPrefix = new Map()
  for (const prefix of prefixes) {
    const objects = await listPrefixTxt(s3, bucket, prefix)
    objectsByPrefix.set(prefix, objects)
    filesByPrefix.set(
      prefix,
      objects.map((obj) => path.posix.basename(obj.Key)),
    )
  }
  const chosen = selectCompleteSnapshotPrefix(prefixes, filesByPrefix, expected)
  if (!chosen) {
    throw new Error(
      `No complete doc-snapshots/<date>/ folder contains all ${expected.length} active sources. Run npm run docs:refresh first.`,
    )
  }
  if (chosen !== prefixes[prefixes.length - 1]) {
    console.warn(
      `Skipping incomplete snapshot prefix ${prefixes[prefixes.length - 1]}; using ${chosen}`,
    )
  }

  const objects = objectsByPrefix.get(chosen) || []
  const destDir = path.join(destRoot, 'official-docs')
  await fs.mkdir(destDir, { recursive: true })
  for (const obj of objects) {
    const got = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: obj.Key }))
    const body = await got.Body.transformToString('utf8')
    const name = path.posix.basename(obj.Key)
    await fs.writeFile(path.join(destDir, name), body)
  }
  return { prefix: chosen, count: objects.length }
}

async function writeOfficialKnowledge(destRoot) {
  const facts = JSON.parse(
    await fs.readFile(path.join(ROOT, 'shared/officialKnowledge.json'), 'utf8'),
  )
  const lines = [
    '# Official knowledge facts',
    '',
    'Study aid only. These facts come from shared/officialKnowledge.json and cite official AWS documentation.',
    '',
  ]
  for (const fact of facts) {
    lines.push(`## ${fact.id} (${fact.cert})`)
    lines.push('')
    lines.push(String(fact.fact || '').trim())
    lines.push('')
    if (fact.sourceUrl) lines.push(`Source: ${fact.sourceUrl}`)
    lines.push('')
  }
  await fs.writeFile(path.join(destRoot, 'official-knowledge.md'), lines.join('\n'))
  return facts.length
}

async function extractWeekLessons(aicoRoot, sha, allowlist, destRoot) {
  const names = (await git(aicoRoot, ['ls-tree', '-r', '--name-only', sha]))
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
  let copied = 0
  const skipped = []
  for (const week of WEEK_PREFIXES) {
    for (const gitPath of names) {
      if (!gitPath.startsWith(`${week.gitPrefix}/`)) continue
      if (!weekRelAllowed(gitPath, week.gitPrefix)) {
        skipped.push(gitPath)
        continue
      }
      const rel = `${week.dest}/${gitPath.slice(week.gitPrefix.length + 1)}`
      if (!matchesAllowlist(rel, allowlist)) {
        skipped.push(gitPath)
        continue
      }
      const body = await git(aicoRoot, ['show', `${sha}:${gitPath}`])
      await writeFileEnsured(path.join(destRoot, rel), body)
      copied += 1
    }
  }
  return { copied, skipped: skipped.length }
}

async function main() {
  const args = parseArgs(process.argv)
  const allowlist = JSON.parse(await fs.readFile(args.allowlistPath, 'utf8'))
  const sha = await pinMainSha(args.aicoRoot, args.sha)
  const outputs = JSON.parse(await fs.readFile(path.join(ROOT, 'amplify_outputs.json'), 'utf8'))
  const bucket = outputs?.storage?.bucket_name
  if (!bucket) throw new Error('amplify_outputs.json missing storage.bucket_name')

  await fs.rm(STAGING, { recursive: true, force: true })
  await fs.mkdir(STAGING, { recursive: true })

  try {
    const snapshots = await downloadSnapshots(bucket, STAGING)
    const factCount = await writeOfficialKnowledge(STAGING)
    const weeks = await extractWeekLessons(args.aicoRoot, sha, allowlist, STAGING)

    const manifest = {
      assembledAt: new Date().toISOString(),
      aicoSha: sha,
      aicoRoot: args.aicoRoot,
      snapshots,
      officialKnowledgeFacts: factCount,
      weekLessonFiles: weeks.copied,
      skippedWeekFiles: weeks.skipped,
    }
    await fs.writeFile(
      path.join(STAGING, 'corpus-manifest.json'),
      `${JSON.stringify(manifest, null, 2)}\n`,
    )
    await fs.rm(OUT, { recursive: true, force: true })
    await fs.rename(STAGING, OUT)
    console.log(JSON.stringify(manifest, null, 2))
  } catch (err) {
    await fs.rm(STAGING, { recursive: true, force: true })
    throw err
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
