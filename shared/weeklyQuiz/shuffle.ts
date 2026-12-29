/** Stable shuffle so a refresh resumes the same order. */
export function seededShuffle<T>(items: readonly T[], seed: string): T[] {
  const copy = [...items]
  let state = hashSeed(seed)
  for (let i = copy.length - 1; i > 0; i -= 1) {
    state = nextState(state)
    const j = state % (i + 1)
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

function hashSeed(seed: string): number {
  let hash = 2166136261
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function nextState(state: number): number {
  return (Math.imul(state, 1664525) + 1013904223) >>> 0
}
