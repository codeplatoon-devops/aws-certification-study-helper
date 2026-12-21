/** Sudden-death tiebreaker progression (0 main-score points). */
export function tiebreakSubsAfterReveal(
  eligible: readonly string[],
  correctSubs: readonly string[],
): { remaining: string[]; soleWinner: string | null } {
  if (correctSubs.length === 1) {
    return { remaining: [], soleWinner: correctSubs[0] ?? null }
  }
  if (correctSubs.length === 0) {
    return { remaining: [...eligible], soleWinner: null }
  }
  return {
    remaining: correctSubs.filter((sub) => eligible.includes(sub)),
    soleWinner: null,
  }
}