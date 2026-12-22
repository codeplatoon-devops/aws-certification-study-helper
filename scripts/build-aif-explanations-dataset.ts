/**
 * Build question-banks/validated/aif/explanations.json from upstream + incoming CSVs.
 *
 * Run: node --experimental-strip-types scripts/build-aif-explanations-dataset.ts
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { deriveStructuredRationales } from '../shared/aif/deriveStructuredRationales.ts'
import { bankItemId } from '../shared/bankIngest.ts'
import {
  drawableItems,
  parseBankRow,
  parseCsv,
  type BankCsvRow,
  type BankManifest,
  type ParsedBankQuestion,
} from '../shared/questionBank.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifestPath = path.join(root, 'question-banks/validated/aif/manifest.json')
const outPath = path.join(root, 'question-banks/validated/aif/explanations.json')
const upstreamPath = path.join(root, 'question-banks/upstream/aif/aip.csv')
const foxtrotPath = path.join(
  root,
  'question-banks/incoming/aif-foxtrot-domains-1-3-2026.csv',
)
const patchesPath = path.join(
  root,
  'question-banks/incoming/aif-currency-patches-2026.csv',
)

const FOXTROT_FILE = 'aif-foxtrot-domains-1-3-2026.csv'

type RowMaps = {
  upstreamByNumber: Map<number, ParsedBankQuestion>
  foxtrotByNumber: Map<number, ParsedBankQuestion>
  patchesByBankId: Map<string, ParsedBankQuestion>
}

function loadCsvRows(filePath: string): BankCsvRow[] {
  if (!fs.existsSync(filePath)) return []
  const text = fs.readFileSync(filePath, 'utf8')
  const { rows } = parseCsv(text)
  return rows as BankCsvRow[]
}

function indexQuestions(
  rows: BankCsvRow[],
  sourceFile: string,
): Map<number, ParsedBankQuestion> {
  const map = new Map<number, ParsedBankQuestion>()
  for (const row of rows) {
    const parsed = parseBankRow({ ...row, cert: row.cert ?? 'aif' })
    if (!parsed.ok) {
      throw new Error(`${sourceFile} row ${row.question_number}: ${parsed.issues.map((i) => i.reason).join('; ')}`)
    }
    map.set(parsed.question.questionNumber, parsed.question)
  }
  return map
}

function loadPatches(rows: BankCsvRow[]): Map<string, ParsedBankQuestion> {
  const map = new Map<string, ParsedBankQuestion>()
  for (const row of rows) {
    const parsed = parseBankRow({ ...row, cert: row.cert ?? 'aif' })
    if (!parsed.ok) {
      throw new Error(`patch row ${row.question_number}: ${parsed.issues.map((i) => i.reason).join('; ')}`)
    }
    const bankId =
      (row as BankCsvRow & { bank_id?: string }).bank_id?.trim() ||
      bankItemId('aif', 'aip.csv', parsed.question.questionNumber)
    map.set(bankId, parsed.question)
  }
  return map
}

function buildRowMaps(): RowMaps {
  return {
    upstreamByNumber: indexQuestions(loadCsvRows(upstreamPath), 'aip.csv'),
    foxtrotByNumber: indexQuestions(loadCsvRows(foxtrotPath), FOXTROT_FILE),
    patchesByBankId: loadPatches(loadCsvRows(patchesPath)),
  }
}

function resolveQuestion(
  manifestItem: BankManifest['items'][number],
  maps: RowMaps,
): ParsedBankQuestion | undefined {
  const id = manifestItem.id
  if (maps.patchesByBankId.has(id)) {
    return maps.patchesByBankId.get(id)
  }
  if (manifestItem.file === FOXTROT_FILE) {
    return maps.foxtrotByNumber.get(manifestItem.question_number)
  }
  if (manifestItem.file === 'aip.csv') {
    return maps.upstreamByNumber.get(manifestItem.question_number)
  }
  return undefined
}

function main() {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as BankManifest
  const valid = drawableItems(manifest)
  const maps = buildRowMaps()
  const upstreamPresent = fs.existsSync(upstreamPath)

  const items: Record<string, ReturnType<typeof deriveStructuredRationales>> = {}
  const missing: string[] = []

  for (const entry of valid) {
    const question = resolveQuestion(entry, maps)
    if (!question) {
      missing.push(entry.id)
      continue
    }
    items[entry.id] = deriveStructuredRationales(question)
  }

  const payload = {
    cert: 'aif',
    generatedAt: new Date().toISOString().slice(0, 10),
    upstreamAipCsvPresent: upstreamPresent,
    counts: {
      manifestValid: valid.length,
      explained: Object.keys(items).length,
    },
    items,
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  fs.writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')

  console.log(
    `Wrote ${Object.keys(items).length}/${valid.length} explanations to ${path.relative(root, outPath)}`,
  )
  if (!upstreamPresent) {
    console.error(
      'Upstream aip.csv missing at question-banks/upstream/aif/aip.csv — fetch from aico-instructor-resources before expecting full coverage.',
    )
  }
  if (missing.length > 0) {
    console.error(`Missing source rows for ${missing.length} valid manifest ids (first 5): ${missing.slice(0, 5).join(', ')}`)
    process.exitCode = 1
  }
}

main()