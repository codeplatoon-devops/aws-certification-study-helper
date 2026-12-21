import type { JeopardyStanding } from './types.ts'

export type RankedStanding = JeopardyStanding & {
  rankLabel: string
}

/** Competition ranking with T- prefix for ties; stable name sort within a rank band. */
export function rankStandings(
  standings: readonly JeopardyStanding[],
): RankedStanding[] {
  const sorted = [...standings].sort(
    (a, b) => b.score - a.score || a.displayName.localeCompare(b.displayName),
  )
  const out: RankedStanding[] = []
  let index = 0
  while (index < sorted.length) {
    const score = sorted[index]!.score
    const band: JeopardyStanding[] = []
    while (index < sorted.length && sorted[index]!.score === score) {
      band.push(sorted[index]!)
      index += 1
    }
    band.sort((a, b) => a.displayName.localeCompare(b.displayName))
    const rankNumber = out.length + 1
    const tied = band.length > 1
    const rankLabel = tied ? `T-${rankNumber}` : String(rankNumber)
    for (const row of band) {
      out.push({ ...row, rankLabel })
    }
  }
  return out
}