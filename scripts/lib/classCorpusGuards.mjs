/**
 * Guards for class-corpus ingest and snapshot selection.
 * Removed or newly excluded sources must not stay in the RAG index.
 */
import fs from 'node:fs/promises'
import path from 'node:path'

export const CLASS_CORPUS_MANIFEST = 'corpus-manifest.json'

export function retainListedManifestRows({
  existing,
  processedSources,
  listedSources,
}) {
  const kept = []
  for (const [source, row] of existing) {
    if (processedSources.has(source)) continue
    if (!listedSources.has(source)) continue
    kept.push(row)
  }
  return kept
}

export function chapterBundleFilesToDelete(names) {
  return names.filter((name) => /^chapter-.*\.md$/i.test(name))
}

export function expectedSnapshotFileNames(sources) {
  return (sources || [])
    .filter((source) => source && source.status === 'active' && source.id)
    .map((source) => `${source.id}.txt`)
}

export function snapshotPrefixIsComplete(fileNames, expectedNames) {
  if (!expectedNames.length) return fileNames.length > 0
  const present = new Set(fileNames)
  return expectedNames.every((name) => present.has(name))
}

export function selectCompleteSnapshotPrefix(prefixesNewestLast, filesByPrefix, expectedNames) {
  const prefixes = [...prefixesNewestLast].reverse()
  for (const prefix of prefixes) {
    const files = filesByPrefix.get(prefix) || []
    if (snapshotPrefixIsComplete(files, expectedNames)) return prefix
  }
  return null
}

export async function assertClassCorpusReady(sourceDir) {
  const manifestPath = path.join(sourceDir, CLASS_CORPUS_MANIFEST)
  try {
    const raw = await fs.readFile(manifestPath, 'utf8')
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || !parsed.assembledAt) {
      throw new Error('incomplete')
    }
  } catch {
    throw new Error(
      `${sourceDir} is missing a completed ${CLASS_CORPUS_MANIFEST}. Re-run npm run assemble:corpus before ingest.`,
    )
  }
}
