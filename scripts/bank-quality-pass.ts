#!/usr/bin/env node
/**
 * Offline bank quality pass.
 *
 * Default is a dry run: structural checks only, no Bedrock, no DynamoDB writes.
 * --live would call two models. This script refuses --live unless
 * BANK_QUALITY_LIVE=1, and even then it only writes a local report.
 *
 * Usage:
 *   node --experimental-strip-types scripts/bank-quality-pass.ts
 *   node --experimental-strip-types scripts/bank-quality-pass.ts --csv question-banks/fixtures/sample-clf.csv
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  indexCsvQualityItems,
  manifestQualityIssues,
  matchManifestCsvItem,
  qualityReportRow,
  stemKeyChecksRan,
  type QualityItem,
} from '../shared/bankQuality.ts'
import {
  parseBankRow,
  parseCsv,
  type BankCsvRow,
} from '../shared/questionBank.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const live = args.includes('--live')
const csvFlag = args.indexOf('--csv')
const csvOverride =
  csvFlag >= 0 && args[csvFlag + 1] ? path.resolve(args[csvFlag + 1]) : null

if (live && process.env.BANK_QUALITY_LIVE !== '1') {
  console.error(
    'Refusing --live. Set BANK_QUALITY_LIVE=1 after a staff window, and still do not write the bank table from this script.',
  )
  process.exit(2)
}

if (live) {
  console.error(
    'Live two-model Bedrock scoring is not run from this implementation pass. Write the dry-run report first.',
  )
  process.exit(2)
}

type ManifestFile = {
  cert?: string
  items?: Array<{
    id?: string
    status?: string
    file?: string
    question_number?: number
    ingestFile?: string
    notes?: string
  }>
}

type IndexedCsvItem = QualityItem & {
  cert?: string
  file?: string
  questionNumber?: number
}

function listCsvFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return []
  const out: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...listCsvFiles(full))
    else if (entry.isFile() && entry.name.endsWith('.csv')) out.push(full)
  }
  return out
}

function certFromPath(csvPath: string): 'clf' | 'aif' | undefined {
  const rel = path.relative(root, csvPath).replaceAll('\\', '/')
  if (rel.includes('/clf/') || rel.includes('ccp') || rel.includes('sample-clf')) {
    return 'clf'
  }
  if (rel.includes('/aif/') || rel.includes('aif') || rel.includes('aip')) {
    return 'aif'
  }
  return undefined
}

function qualityItemsFromCsv(csvPath: string): {
  items: IndexedCsvItem[]
  skipped: Array<{ csv: string; row: number; reason: string }>
} {
  const parsedCsv = parseCsv(fs.readFileSync(csvPath, 'utf8'))
  const items: IndexedCsvItem[] = []
  const skipped: Array<{ csv: string; row: number; reason: string }> = []
  const csv = path.relative(root, csvPath)
  const file = path.basename(csvPath)
  const pathCert = certFromPath(csvPath)
  for (const [index, row] of parsedCsv.rows.entries()) {
    const parsed = parseBankRow(row as BankCsvRow)
    if (!parsed.ok) {
      skipped.push({
        csv,
        row: index + 1,
        reason:
          parsed.issues.map((issue) => issue.reason).join('; ') ||
          'row could not be parsed',
      })
      continue
    }
    const bankId =
      typeof (row as { bank_id?: unknown }).bank_id === 'string'
        ? String((row as { bank_id?: string }).bank_id)
        : ''
    const cert = parsed.question.cert ?? pathCert
    const questionNumber = parsed.question.questionNumber || index + 1
    items.push({
      id:
        bankId ||
        (cert ? `${cert}:${file}:${questionNumber}` : `csv:${file}:${questionNumber}`),
      stem: parsed.question.stem,
      options: parsed.question.options,
      correctIndexes: parsed.question.correctIndexes,
      cert,
      file,
      questionNumber,
    })
  }
  return { items, skipped }
}

const csvPaths = csvOverride
  ? [csvOverride]
  : [
      ...listCsvFiles(path.join(root, 'question-banks/incoming')),
      ...listCsvFiles(path.join(root, 'question-banks/upstream')),
    ].filter((file) => fs.existsSync(file))

const csvParsed = csvPaths.map((csvPath) => qualityItemsFromCsv(csvPath))
const csvItems = csvParsed.flatMap((row) => row.items)
const skippedCsvRows = csvParsed.flatMap((row) => row.skipped)
const csvIndex = indexCsvQualityItems(csvItems)
const csvFilesByName = new Map<string, string[]>()
for (const csvPath of csvPaths) {
  const name = path.basename(csvPath)
  const list = csvFilesByName.get(name) ?? []
  list.push(path.relative(root, csvPath))
  csvFilesByName.set(name, list)
}

const manifestReports: Array<{
  id: string
  cert: string
  file?: string
  structural: ReturnType<typeof manifestQualityIssues>
  recommendNeedsEdit: boolean
  reasons: string[]
  csvMatched: boolean
}> = []

const fileMatchCounts = new Map<string, { matched: number; total: number }>()

for (const cert of ['clf', 'aif'] as const) {
  const manifestPath = path.join(
    root,
    'question-banks/validated',
    cert,
    'manifest.json',
  )
  if (!fs.existsSync(manifestPath)) continue
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as ManifestFile
  for (const row of manifest.items ?? []) {
    const id = String(row.id ?? '').trim()
    if (!id) continue
    const structural = manifestQualityIssues({
      id,
      status: row.status,
      notes: row.notes,
    })
    const csvItem = matchManifestCsvItem(
      {
        id,
        cert,
        file: row.file,
        question_number: row.question_number,
        ingestFile: row.ingestFile,
      },
      csvIndex,
    )
    const csvRow = csvItem ? qualityReportRow(csvItem) : null
    if (csvRow) structural.push(...csvRow.structural)
    if (row.file) {
      const key = `${cert}:${row.file}`
      const current = fileMatchCounts.get(key) ?? { matched: 0, total: 0 }
      current.total += 1
      if (csvItem) current.matched += 1
      fileMatchCounts.set(key, current)
    }
    manifestReports.push({
      id,
      cert,
      file: row.file,
      structural,
      recommendNeedsEdit: csvRow?.recommendNeedsEdit ?? false,
      reasons: [
        ...structural.map((issue) => issue.reason),
        ...(csvRow?.reasons ?? []),
      ],
      csvMatched: Boolean(csvItem),
    })
  }
}

const unmatchedCsv = csvItems
  .filter((item) => !manifestReports.some((row) => row.id === item.id))
  .map((item) => qualityReportRow(item))

const csvMatched = manifestReports.filter((row) => row.csvMatched).length
const stemChecksRan = stemKeyChecksRan({
  csvFilesFound: csvPaths.length,
  csvMatched,
})

const report = {
  mode: 'dry-run',
  csv: csvPaths.map((file) => path.relative(root, file)),
  checkedAt: new Date().toISOString(),
  models: [],
  costUsd: 0,
  stemKeyChecksRan: stemChecksRan,
  csvMatched,
  unmatchedFiles: [...fileMatchCounts.entries()]
    .filter(([, counts]) => counts.matched === 0)
    .map(([file]) => file)
    .sort(),
  manifests: manifestReports,
  unmatchedCsv,
  skippedCsvRows,
}

const outDir = path.join(root, 'question-banks/quality-reports')
fs.mkdirSync(outDir, { recursive: true })
const outFile = path.join(outDir, 'dry-run.json')
fs.writeFileSync(outFile, `${JSON.stringify(report, null, 2)}\n`)

const flagged = [
  ...manifestReports.filter(
    (row) => row.structural.length > 0 || row.recommendNeedsEdit,
  ),
  ...unmatchedCsv.filter(
    (row) => row.structural.length > 0 || row.recommendNeedsEdit,
  ),
]

const md: string[] = [
  '# Bank quality dry-run',
  '',
  `- Checked at: ${report.checkedAt}`,
  `- Mode: dry-run (no Bedrock, no bank writes)`,
  `- Manifest rows: ${manifestReports.length}`,
  `- CSV files found: ${csvPaths.length}`,
  `- CSV matched: ${csvMatched}`,
  `- Flagged: ${flagged.length}`,
  `- Skipped CSV rows: ${skippedCsvRows.length}`,
  '',
]
if (!stemChecksRan) {
  md.push(
    'Stem and key checks did not run for unmatched rows. Missing CSVs are not a clean bank.',
    '',
  )
}
if (report.unmatchedFiles.length > 0) {
  md.push('## Unmatched files', '')
  for (const file of report.unmatchedFiles) md.push(`- ${file}`)
  md.push('')
}
md.push('## Flagged ids', '')
if (flagged.length === 0) {
  md.push(stemChecksRan ? 'None.' : 'No cite flags. Stem/key checks did not run.')
} else {
  for (const row of flagged) {
    md.push(`- \`${row.id}\`: ${row.reasons.join('; ') || 'flagged'}`)
  }
}
md.push('')

const mdFile = path.join(outDir, 'dry-run.md')
fs.writeFileSync(mdFile, `${md.join('\n')}\n`)

console.log(
  JSON.stringify({
    mode: report.mode,
    checked: manifestReports.length + unmatchedCsv.length,
    csvMatched,
    stemKeyChecksRan: stemChecksRan,
    flagged: flagged.length,
    skipped: skippedCsvRows.length,
    report: path.relative(root, outFile),
    staffReport: path.relative(root, mdFile),
  }),
)
