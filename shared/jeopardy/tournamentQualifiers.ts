export type HeatPlayerStats = {
  studentSub: string
  heatScore: number
  heatAnswered: number
  heatCorrect: number
  displayName: string
}

export function accuracyRatio(answered: number, correct: number): number {
  if (answered <= 0) return 0
  return correct / answered
}

export function compareHeatPlayers(a: HeatPlayerStats, b: HeatPlayerStats): number {
  if (b.heatScore !== a.heatScore) return b.heatScore - a.heatScore
  const accA = accuracyRatio(a.heatAnswered, a.heatCorrect)
  const accB = accuracyRatio(b.heatAnswered, b.heatCorrect)
  if (accB !== accA) return accB - accA
  return a.displayName.localeCompare(b.displayName)
}

/**
 * Top N per heat session with accuracy tie-breaker.
 * Players tied on score and accuracy at the cutoff all advance.
 */
export function pickQualifiersPerRoom(
  players: HeatPlayerStats[],
  advancePerRoom: number,
): string[] {
  if (advancePerRoom <= 0 || players.length === 0) return []
  const sorted = [...players].sort(compareHeatPlayers)
  if (sorted.length <= advancePerRoom) {
    return sorted.map((p) => p.studentSub)
  }
  const cutoff = sorted[advancePerRoom - 1]!
  const cutoffScore = cutoff.heatScore
  const cutoffAcc = accuracyRatio(cutoff.heatAnswered, cutoff.heatCorrect)
  const qualified: string[] = []
  for (const row of sorted) {
    const acc = accuracyRatio(row.heatAnswered, row.heatCorrect)
    const atOrAboveCutoff =
      row.heatScore > cutoffScore ||
      (row.heatScore === cutoffScore && acc >= cutoffAcc)
    if (!atOrAboveCutoff) break
    qualified.push(row.studentSub)
  }
  return qualified
}