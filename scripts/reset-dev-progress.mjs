#!/usr/bin/env node
/**
 * Reset developmental study progress while keeping Cognito users and course library.
 *
 * Uses AWS_PROFILE=codeplatoon and DynamoDB directly. No Cognito password user.
 *
 * Usage:
 *   node scripts/reset-dev-progress.mjs --dry-run
 *   AWS_PROFILE=codeplatoon node scripts/reset-dev-progress.mjs
 */
import { deleteItem, resolveTable, scanAll } from './awsAdmin.mjs'

const dryRun = process.argv.includes('--dry-run')

function isSmokeFeatureRequest(row) {
  const title = String(row.title ?? '').toLowerCase()
  const desc = String(row.description ?? '').toLowerCase()
  const blob = `${title}\n${desc}`
  return (
    /smoke\s*test/.test(blob) ||
    /dev\s*test/.test(blob) ||
    /test request/.test(title) ||
    title === 'test' ||
    title.startsWith('test ')
  )
}

async function deleteAll(table, rows, label) {
  console.log(`${label}: ${rows.length}`)
  if (dryRun || rows.length === 0) return 0
  let n = 0
  for (const row of rows) {
    if (!row.id) continue
    try {
      await deleteItem(table, row.id)
      n += 1
    } catch (err) {
      console.warn(`  fail ${label} ${row.id}: ${err instanceof Error ? err.message : err}`)
    }
  }
  return n
}

async function main() {
  console.log(dryRun ? 'DRY RUN' : 'LIVE DELETE', 'with AWS_PROFILE=' + (process.env.AWS_PROFILE ?? 'default'))

  const progressModels = [
    'Attempt',
    'TutorThread',
    'Flashcard',
    'UsageEvent',
    'ErrorLog',
    'StudentProfile',
    'StudyCheckIn',
  ]

  for (const name of progressModels) {
    const table = await resolveTable(name)
    const rows = await scanAll(table)
    const deleted = await deleteAll(table, rows, name)
    if (!dryRun) console.log(`  deleted ${deleted}`)
  }

  const requestTable = await resolveTable('FeatureRequest')
  const requests = await scanAll(requestTable)
  const smoke = requests.filter(isSmokeFeatureRequest)
  const keep = requests.filter((r) => !isSmokeFeatureRequest(r))
  console.log(
    `FeatureRequest: ${requests.length} total, smoke/dev=${smoke.length}, keep=${keep.length}`,
  )
  for (const r of keep) {
    console.log(`  keep: ${String(r.title ?? '').slice(0, 80)}`)
  }
  const deleted = await deleteAll(requestTable, smoke, 'FeatureRequest (smoke/dev only)')
  if (!dryRun) console.log(`  deleted smoke ${deleted}`)

  const keepModels = process.argv.includes('--count-chunks')
    ? ['Material', 'ClassMaterial', 'CourseChunk', 'ClassChunk']
    : ['Material', 'ClassMaterial']
  for (const name of keepModels) {
    const table = await resolveTable(name)
    const rows = await scanAll(table)
    console.log(`KEEP ${name}: ${rows.length}`)
  }
  if (!process.argv.includes('--count-chunks')) {
    console.log('KEEP CourseChunk/ClassChunk: (skipped; pass --count-chunks to tally)')
  }

  console.log(dryRun ? 'Dry run complete.' : 'Progress reset complete.')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
