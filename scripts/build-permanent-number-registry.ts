#!/usr/bin/env node
/**
 * Build or refresh question-banks/permanent-number-registry.json from validated manifests.
 * Stable ordering: cert, then bank id lexicographic. Existing assignments are preserved.
 *
 * Usage:
 *   node --experimental-strip-types scripts/build-permanent-number-registry.ts
 *   node --experimental-strip-types scripts/build-permanent-number-registry.ts --write-manifest
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  defaultRegistryPath,
  emptyRegistry,
  type PermanentNumberRegistry,
} from '../shared/permanentNumberRegistry.ts'
import type { CertTrack } from '../shared/questionBank.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const writeManifest = process.argv.includes('--write-manifest')

function manifestPath(cert: CertTrack) {
  return path.join(root, 'question-banks/validated', cert, 'manifest.json')
}

function loadManifest(cert: CertTrack) {
  const file = manifestPath(cert)
  return JSON.parse(fs.readFileSync(file, 'utf8')) as {
    items?: Array<{ id: string; permanent_number?: number }>
  }
}

function collectIds(cert: CertTrack): string[] {
  const items = loadManifest(cert).items ?? []
  const ids = [...new Set(items.map((row) => row.id).filter(Boolean))]
  ids.sort((a, b) => a.localeCompare(b))
  return ids
}

function buildRegistry(): PermanentNumberRegistry {
  const registryPath = defaultRegistryPath(root)
  let registry = emptyRegistry()
  if (fs.existsSync(registryPath)) {
    registry = JSON.parse(fs.readFileSync(registryPath, 'utf8')) as PermanentNumberRegistry
  }
  const generatedAt = new Date().toISOString()
  for (const cert of ['clf', 'aif'] as const) {
    const track = registry.tracks[cert]
    const ids = collectIds(cert)
    let cursor =
      track.nextNumber >= 1
        ? track.nextNumber
        : Math.max(0, ...Object.values(track.byBankId)) + 1 || 1
    for (const id of ids) {
      if (track.byBankId[id] == null) {
        track.byBankId[id] = cursor
        cursor += 1
      }
    }
    const maxAssigned = Math.max(0, ...Object.values(track.byBankId))
    track.nextNumber = maxAssigned + 1
  }
  registry.generatedAt = generatedAt
  return registry
}

function patchManifests(registry: PermanentNumberRegistry) {
  for (const cert of ['clf', 'aif'] as const) {
    const file = manifestPath(cert)
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      items?: Array<Record<string, unknown>>
    }
    for (const item of manifest.items ?? []) {
      const id = String(item.id ?? '')
      const num = registry.tracks[cert].byBankId[id]
      if (num != null) item.permanent_number = num
    }
    fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}\n`)
  }
}

const registry = buildRegistry()
const outPath = defaultRegistryPath(root)
fs.writeFileSync(outPath, `${JSON.stringify(registry, null, 2)}\n`)
console.log(`wrote ${path.relative(root, outPath)}`)
console.log(
  `clf: ${Object.keys(registry.tracks.clf.byBankId).length} ids, next ${registry.tracks.clf.nextNumber}`,
)
console.log(
  `aif: ${Object.keys(registry.tracks.aif.byBankId).length} ids, next ${registry.tracks.aif.nextNumber}`,
)
if (writeManifest) {
  patchManifests(registry)
  console.log('updated validated manifests with permanent_number')
}