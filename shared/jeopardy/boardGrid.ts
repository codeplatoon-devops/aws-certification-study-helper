export type JeopardyDomainBoardEntry = {
  domainNumber: number | null
  label: string
  remaining: number
}

/** Display dollars for classic board rows (bottom → top: $100 … $500). */
export const JEOPARDY_BOARD_DOLLARS = [100, 200, 300, 400, 500] as const

export type BoardCell = {
  domainKey: number
  dollarValue: number
  tierIndex: number
  available: boolean
  depleted: boolean
}

export type BoardColumn = {
  entry: JeopardyDomainBoardEntry
  domainKey: number | null
  cells: BoardCell[]
}

/**
 * Classic 5-tier board column. Tier `tierIndex` (0 = $100) is playable when
 * `remaining > tierIndex`. Scoring still uses host `pointValue` 1× / 2×.
 */
export function jeopardyBoardColumns(
  board: readonly JeopardyDomainBoardEntry[],
  untaggedKey: number,
): BoardColumn[] {
  return board.map((entry) => {
    const domainKey =
      entry.domainNumber == null ? untaggedKey : entry.domainNumber
    const remaining = Math.max(0, entry.remaining)
    const cells: BoardCell[] = JEOPARDY_BOARD_DOLLARS.map((dollarValue, tierIndex) => {
      const available = remaining > tierIndex
      return {
        domainKey,
        dollarValue,
        tierIndex,
        available,
        depleted: !available,
      }
    })
    return { entry, domainKey, cells }
  })
}

export function displayDollarAmount(baseDollar: number, pointValue: number): number {
  return baseDollar * (pointValue === 2 ? 2 : 1)
}