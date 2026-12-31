/**
 * Fingerprint of what students answer on a bank item. Ingest stores it as
 * `ingestSourceHash` so a later upsert can tell a staff repair apart from an
 * edited CSV. Node only (node:crypto).
 */
import { createHash } from 'node:crypto'
import { sanitizeBankText } from './bankText.ts'

function parseList(raw: string | undefined): unknown[] | null {
  try {
    const parsed = JSON.parse(raw ?? '[]') as unknown
    return Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

export function bankSourceHash(item: {
  stem?: string
  optionsJson?: string
  correctIndexesJson?: string
}): string {
  const options = parseList(item.optionsJson)
  const indexes = parseList(item.correctIndexesJson)
  return createHash('sha256')
    .update(
      JSON.stringify([
        sanitizeBankText(item.stem ?? ''),
        options
          ? options.map((option) => sanitizeBankText(String(option)))
          : item.optionsJson,
        indexes
          ? indexes.map(Number).sort((a, b) => a - b)
          : item.correctIndexesJson,
      ]),
    )
    .digest('hex')
}
