/**
 * Git-tracked map from BankItem id → permanent number. Numbers are never reused.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { CertTrack } from './questionBank.ts'

export const REGISTRY_FILENAME = 'permanent-number-registry.json'

export type PermanentTrackRegistry = {
  /** One greater than the highest assigned permanent number for this track. */
  nextNumber: number
  byBankId: Record<string, number>
}

export type PermanentNumberRegistry = {
  version: 1
  generatedAt: string
  tracks: Record<CertTrack, PermanentTrackRegistry>
}

const DEFAULT_TRACK: PermanentTrackRegistry = { nextNumber: 1, byBankId: {} }

export function emptyRegistry(isoDate = new Date().toISOString()): PermanentNumberRegistry {
  return {
    version: 1,
    generatedAt: isoDate,
    tracks: {
      clf: { ...DEFAULT_TRACK, byBankId: {} },
      aif: { ...DEFAULT_TRACK, byBankId: {} },
    },
  }
}

export function defaultRegistryPath(root?: string): string {
  const base =
    root ??
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  return path.join(base, 'question-banks', REGISTRY_FILENAME)
}

export function loadPermanentNumberRegistry(
  registryPath: string,
): PermanentNumberRegistry {
  const raw = fs.readFileSync(registryPath, 'utf8')
  const parsed = JSON.parse(raw) as PermanentNumberRegistry
  if (parsed.version !== 1 || !parsed.tracks?.clf || !parsed.tracks?.aif) {
    throw new Error(`unsupported registry at ${registryPath}`)
  }
  return parsed
}

export function savePermanentNumberRegistry(
  registryPath: string,
  registry: PermanentNumberRegistry,
): void {
  fs.writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`)
}

export function lookupPermanentNumber(
  registry: PermanentNumberRegistry,
  bankId: string,
): number | undefined {
  const cert = bankId.startsWith('aif:') ? 'aif' : bankId.startsWith('clf:') ? 'clf' : null
  if (!cert) return undefined
  const value = registry.tracks[cert].byBankId[bankId]
  return Number.isInteger(value) && value >= 1 ? value : undefined
}

/** Next number that `ensurePermanentNumber` would assign for this cert (no mutation). */
export function peekNextPermanentNumber(
  registry: PermanentNumberRegistry,
  cert: CertTrack,
): number {
  const track = registry.tracks[cert]
  return track.nextNumber >= 1 ? track.nextNumber : 1
}

/** Assign the next unused permanent number for this bank id (never reuse). */
export function ensurePermanentNumber(
  registry: PermanentNumberRegistry,
  bankId: string,
): { number: number; newlyAllocated: boolean } {
  const existing = lookupPermanentNumber(registry, bankId)
  if (existing != null) return { number: existing, newlyAllocated: false }
  const cert = bankId.startsWith('aif:') ? 'aif' : bankId.startsWith('clf:') ? 'clf' : null
  if (!cert) throw new Error(`cannot allocate permanent number for ${bankId}`)
  const track = registry.tracks[cert]
  const num = track.nextNumber >= 1 ? track.nextNumber : 1
  track.byBankId[bankId] = num
  track.nextNumber = num + 1
  return { number: num, newlyAllocated: true }
}

export function bankIdForPermanentNumber(
  registry: PermanentNumberRegistry,
  cert: CertTrack,
  permanentNumber: number,
): string | undefined {
  for (const [bankId, num] of Object.entries(registry.tracks[cert].byBankId)) {
    if (num === permanentNumber) return bankId
  }
  return undefined
}

export type RegistryValidationIssue = { reason: string; bankId?: string }

/** Enforce unique positive integers per track and matching manifest hints. */
export function validatePermanentNumberRegistry(
  registry: PermanentNumberRegistry,
  manifestHints?: Array<{ id: string; permanent_number?: number }>,
): RegistryValidationIssue[] {
  const issues: RegistryValidationIssue[] = []
  for (const cert of ['clf', 'aif'] as const) {
    const track = registry.tracks[cert]
    const seen = new Map<number, string>()
    for (const [bankId, num] of Object.entries(track.byBankId)) {
      if (!bankId.startsWith(`${cert}:`)) {
        issues.push({
          bankId,
          reason: `bank id ${bankId} is listed under ${cert} track`,
        })
      }
      if (!Number.isInteger(num) || num < 1) {
        issues.push({ bankId, reason: `permanent number must be a positive integer` })
        continue
      }
      const prior = seen.get(num)
      if (prior) {
        issues.push({
          bankId,
          reason: `duplicate permanent number ${num} (also on ${prior})`,
        })
      } else {
        seen.set(num, bankId)
      }
    }
    const maxAssigned = seen.size === 0 ? 0 : Math.max(...seen.keys())
    if (track.nextNumber !== maxAssigned + 1) {
      issues.push({
        reason: `${cert} nextNumber must be ${maxAssigned + 1}, got ${track.nextNumber}`,
      })
    }
  }
  for (const row of manifestHints ?? []) {
    const fromRegistry = lookupPermanentNumber(registry, row.id)
    if (fromRegistry == null) {
      issues.push({ bankId: row.id, reason: 'manifest id missing from permanent-number registry' })
      continue
    }
    if (
      row.permanent_number != null &&
      Number.isInteger(row.permanent_number) &&
      row.permanent_number !== fromRegistry
    ) {
      issues.push({
        bankId: row.id,
        reason: `manifest permanent_number ${row.permanent_number} disagrees with registry ${fromRegistry}`,
      })
    }
  }
  return issues
}