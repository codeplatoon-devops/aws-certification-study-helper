import type { JeopardyStanding } from './types.ts'
import { rankStandings } from './ranking.ts'

export type PodiumSlot = {
  place: 1 | 2 | 3
  players: JeopardyStanding[]
}

/** Top three competition ranks for podium display (handles ties). */
export function buildPodiumSlots(standings: readonly JeopardyStanding[]): PodiumSlot[] {
  const ranked = rankStandings(standings)
  if (ranked.length === 0) return []
  const slots: PodiumSlot[] = []
  const seenPlaces = new Set<number>()
  for (const row of ranked) {
    const placeNum = Number.parseInt(row.rankLabel.replace(/^T-/, ''), 10)
    if (!Number.isFinite(placeNum) || placeNum > 3 || seenPlaces.has(placeNum)) continue
    seenPlaces.add(placeNum)
    const band = ranked.filter((entry) => {
      const n = Number.parseInt(entry.rankLabel.replace(/^T-/, ''), 10)
      return n === placeNum
    })
    slots.push({
      place: placeNum as 1 | 2 | 3,
      players: band,
    })
    if (seenPlaces.size >= 3) break
  }
  return slots.sort((a, b) => a.place - b.place)
}

export function accuracyPercent(standing: JeopardyStanding): number | null {
  const answered = standing.roundsAnswered
  const correct = standing.roundsCorrect
  if (answered == null || correct == null || answered === 0) return null
  return Math.round((correct / answered) * 100)
}