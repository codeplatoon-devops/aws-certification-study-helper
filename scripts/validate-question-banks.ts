#!/usr/bin/env node
/**
 * Structural validation for question-bank CSVs.
 * Exits non-zero on parse/schema failures.
 *
 * Usage:
 *   node scripts/validate-question-banks.mjs
 *   node scripts/validate-question-banks.mjs --incoming
 *   node scripts/validate-question-banks.mjs --fixtures
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  defaultRegistryPath,
  loadPermanentNumberRegistry,
  validatePermanentNumberRegistry,
} from '../shared/permanentNumberRegistry.ts'
import {
  assertRequiredHeaders,
  parseBankRow,
  parseCsv,
} from '../shared/questionBank.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')

const args = new Set(process.argv.slice(2))
const targets = []

if (args.has('--incoming') || args.size === 0) {
  targets.push(path.join(root, 'question-banks/incoming'))
}
if (args.has('--fixtures') || args.size === 0) {
  targets.push(path.join(root, 'question-banks/fixtures'))
}
if (args.has('--validated') || args.size === 0) {
  targets.push(path.join(root, 'question-banks/validated'))
}
if (args.has('--upstream')) {
  targets.push(path.join(root, 'question-banks/upstream'))
}

function walkCsv(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name)
    const st = fs.statSync(full)
    if (st.isDirectory()) walkCsv(full, out)
    else if (name.endsWith('.csv')) out.push(full)
  }
  return out
}

let failures = 0
let checked = 0

for (const dir of targets) {
  for (const file of walkCsv(dir)) {
    const text = fs.readFileSync(file, 'utf8')
    const { headers, rows } = parseCsv(text)
    const headerIssues = assertRequiredHeaders(headers)
    if (headerIssues.length) {
      failures += 1
      console.error(`FAIL ${path.relative(root, file)}: missing headers`, headerIssues)
      continue
    }
    for (const [i, row] of rows.entries()) {
      checked += 1
      const result = parseBankRow(row)
      if (!result.ok) {
        failures += 1
        console.error(
          `FAIL ${path.relative(root, file)} row ${i + 2}:`,
          result.issues.map((x) => x.reason).join('; '),
        )
      }
    }
  }
}

const registryPath = defaultRegistryPath(root)
if (fs.existsSync(registryPath)) {
  const registry = loadPermanentNumberRegistry(registryPath)
  const manifestHints: Array<{ id: string; permanent_number?: number }> = []
  for (const cert of ['clf', 'aif']) {
    const manifestPath = path.join(root, 'question-banks/validated', cert, 'manifest.json')
    if (!fs.existsSync(manifestPath)) continue
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    for (const item of manifest.items ?? []) {
      if (item.id) manifestHints.push(item)
    }
  }
  for (const issue of validatePermanentNumberRegistry(registry, manifestHints)) {
    failures += 1
    console.error(
      `FAIL permanent registry${issue.bankId ? ` ${issue.bankId}` : ''}: ${issue.reason}`,
    )
  }
} else {
  failures += 1
  console.error('FAIL missing question-banks/permanent-number-registry.json')
}

// Manifest drawable gate: validated manifests must not list non-valid as implied published
for (const cert of ['clf', 'aif']) {
  const manifestPath = path.join(root, 'question-banks/validated', cert, 'manifest.json')
  if (!fs.existsSync(manifestPath)) continue
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  const pending = Number(manifest.counts?.pending_review ?? 0)
  const pendingItems = (manifest.items ?? []).filter(
    (item: { status?: string }) => item.status === 'pending_review',
  ).length
  if (pending > 0 || pendingItems > 0) {
    failures += 1
    console.error(
      `FAIL ${cert} manifest still has pending_review items (${pending} counted, ${pendingItems} listed)`,
    )
  }
  for (const item of manifest.items ?? []) {
    if (item.status === 'valid' && !item.file) {
      failures += 1
      console.error(`FAIL ${cert} manifest item ${item.id}: valid but missing file`)
    }
  }
}

if (failures > 0) {
  console.error(`validate-question-banks: ${failures} failure(s) across ${checked} row(s)`)
  process.exit(1)
}
console.log(`validate-question-banks: ok (${checked} row(s) checked)`)
