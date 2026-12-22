/**
 * Add expansion + patch manifest entries. Run once after CSV generation.
 * node --experimental-strip-types scripts/update-aif-manifest-expansion.ts
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifestPath = path.join(root, 'question-banks/validated/aif/manifest.json')
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
  cert: string
  items: Array<Record<string, unknown>>
  counts?: Record<string, number>
  notes?: string
}

const patchIds = [
  'aif:aip.csv:3',
  'aif:aip.csv:9',
  'aif:aip.csv:15',
  'aif:aip.csv:21',
  'aif:aip.csv:46',
  'aif:aip.csv:99',
  'aif:aip.csv:128',
  'aif:aip.csv:145',
  'aif:aip.csv:181',
  'aif:aip.csv:187',
]

const expansionFile = 'aif-foxtrot-domains-1-3-2026.csv'
const expansionItems = Array.from({ length: 65 }, (_, i) => {
  const question_number = i + 1
  return {
    cert: 'aif',
    id: `aif:${expansionFile}:${question_number}`,
    status: 'valid',
    file: expansionFile,
    question_number,
    notes: `Foxtrot expansion 2026-12. Original AIF Domain 1–3 content with explanations. Git pack in question-banks/incoming/${expansionFile}`,
  }
})

const byId = new Map(manifest.items.map((item) => [String(item.id), item]))

for (const id of patchIds) {
  const row = byId.get(id)
  if (!row) throw new Error(`missing manifest id ${id}`)
  row.status = 'valid'
  row.ingestFile = 'aif-currency-patches-2026.csv'
  row.notes = `Currency patch 2026-12 from question-banks/incoming/aif-currency-patches-2026.csv. See question-banks/validated/aif/CURRENCY_FIXES.md.`
}

for (const item of expansionItems) {
  if (byId.has(item.id)) throw new Error(`duplicate ${item.id}`)
  manifest.items.push(item)
}

const counts = { valid: 0, needs_edit: 0, retire: 0, pending_review: 0 }
for (const item of manifest.items) {
  const status = String(item.status ?? '')
  if (status in counts) counts[status as keyof typeof counts] += 1
}
manifest.counts = counts
manifest.notes =
  'Synced from live BankItem on 2026-12-15, expanded 2026-12-22 with 65 Domain 1–3 questions and currency patches for ten upstream rows.'

fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
console.log(`updated manifest: ${JSON.stringify(counts)}`)