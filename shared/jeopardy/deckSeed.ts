/** Mulberry32 PRNG — deterministic from a 32-bit seed. */
export function mulberry32(seed: number): () => number {
  let t = seed >>> 0
  return () => {
    t += 0x6d2b79f5
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

export function hashSeedParts(...parts: (string | number | null | undefined)[]): number {
  const text = parts.map((p) => String(p ?? '')).join('|')
  let h = 2166136261
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Per-board-cell RNG for mirrored decks across TA heat rooms. */
export function cellRandom(
  deckSeed: string,
  domainNumber: number | null,
  tierIndex: number,
  pointValue: number,
): () => number {
  const numeric = hashSeedParts(deckSeed, domainNumber, tierIndex, pointValue)
  return mulberry32(numeric)
}

import { randomBytes } from 'node:crypto'

export function generateDeckSeed(): string {
  return randomBytes(8).toString('hex')
}