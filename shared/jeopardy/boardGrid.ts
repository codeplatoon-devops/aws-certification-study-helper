export type JeopardyDomainBoardEntry = {
  domainNumber: number | null
  label: string
  remaining: number
}

/** Display dollars for classic board rows (top → bottom: $100 … $500). */
export const JEOPARDY_BOARD_DOLLARS = [100, 200, 300, 400, 500] as const

export type BoardCell = {
  domainKey: number
  dollarValue: number
  tierIndex: number
  /** Tile can be selected for a new round. */
  pickable: boolean
  /** Render as a blank used/disabled cell (played or no questions for tier). */
  cleared: boolean
  /** @deprecated use pickable / cleared */
  available: boolean
  /** @deprecated use cleared */
  depleted: boolean
  played: boolean
}

export type BoardColumn = {
  entry: JeopardyDomainBoardEntry
  domainKey: number | null
  cells: BoardCell[]
}

export type PlayedRoundRef = {
  isTiebreaker?: boolean
  openedAt?: string
  bankItemId?: string
  tierIndex?: number
  boardDomainNumber?: number
  domainNumber?: number
  clueValue?: number
  pointValue?: number
  voided?: boolean
}

export function boardCellKey(domainKey: number, tierIndex: number): string {
  return `${domainKey}:${tierIndex}`
}

export function inferTierIndexFromClue(
  clueValue: number | undefined,
  pointValue: number,
): number | null {
  if (typeof clueValue !== 'number' || clueValue <= 0) return null
  const mult = pointValue === 2 ? 2 : 1
  const base = clueValue / mult
  const idx = JEOPARDY_BOARD_DOLLARS.findIndex((d) => d === base)
  return idx >= 0 ? idx : null
}

/** Cells that have been served (main rounds only). */
export function playedBoardCellKeysFromRounds(
  rounds: readonly PlayedRoundRef[],
): string[] {
  const keys = new Set<string>()
  for (const round of rounds) {
    if (round.isTiebreaker) continue
    if (!round.openedAt && !round.bankItemId) continue
    const tierIndex =
      typeof round.tierIndex === 'number'
        ? round.tierIndex
        : inferTierIndexFromClue(round.clueValue, round.pointValue ?? 1)
    const domainKey = round.boardDomainNumber ?? round.domainNumber
    if (tierIndex == null || domainKey == null) continue
    keys.add(boardCellKey(domainKey, tierIndex))
  }
  return [...keys]
}

export function isCellPickable(
  remaining: number,
  tierIndex: number,
  played: boolean,
): boolean {
  return !played && remaining > tierIndex
}

/**
 * Classic 5-tier board column. Rows render $100 at top ($tier 0) through $500 at bottom.
 * A cell is pickable when unused and the domain still has bank depth for that tier.
 */
export function jeopardyBoardColumns(
  board: readonly JeopardyDomainBoardEntry[],
  untaggedKey: number,
  playedCellKeys: ReadonlySet<string> = new Set(),
): BoardColumn[] {
  return board.map((entry) => {
    const domainKey =
      entry.domainNumber == null ? untaggedKey : entry.domainNumber
    const remaining = Math.max(0, entry.remaining)
    const cells: BoardCell[] = JEOPARDY_BOARD_DOLLARS.map((dollarValue, tierIndex) => {
      const played = playedCellKeys.has(boardCellKey(domainKey, tierIndex))
      const hasPool = remaining > tierIndex
      const pickable = isCellPickable(remaining, tierIndex, played)
      const cleared = played || !hasPool
      return {
        domainKey,
        dollarValue,
        tierIndex,
        pickable,
        cleared,
        available: pickable,
        depleted: cleared,
        played,
      }
    })
    return { entry, domainKey, cells }
  })
}

export function boardHasPickableCell(columns: readonly BoardColumn[]): boolean {
  return columns.some((column) => column.cells.some((cell) => cell.pickable))
}

export function displayDollarAmount(baseDollar: number, pointValue: number): number {
  return baseDollar * (pointValue === 2 ? 2 : 1)
}