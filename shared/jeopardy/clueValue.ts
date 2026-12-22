import { JEOPARDY_BOARD_DOLLARS } from './boardGrid.ts'

export function tierClueDollars(
  tierIndex: number,
  doubleJeopardyMultiplier: boolean,
): number {
  const clamped = Math.max(0, Math.min(JEOPARDY_BOARD_DOLLARS.length - 1, tierIndex))
  const base = JEOPARDY_BOARD_DOLLARS[clamped] ?? 100
  return base * (doubleJeopardyMultiplier ? 2 : 1)
}

/** Legacy rounds stored only a 1×/2× multiplier on pointValue, not clue dollars. */
export function legacyClueValueFromMultiplier(pointValue: number): number {
  return pointValue === 2 ? 200 : 100
}

export function resolveRoundClueValue(round: {
  clueValue?: number
  pointValue: number
  isTiebreaker?: boolean
}): number {
  if (round.isTiebreaker) return 0
  if (typeof round.clueValue === 'number' && round.clueValue > 0) {
    return round.clueValue
  }
  return legacyClueValueFromMultiplier(round.pointValue)
}

export function formatJeopardyDollars(value: number): string {
  return `$${value.toLocaleString('en-US')}`
}

export function formatJeopardyScoreDelta(delta: number): string {
  if (delta > 0) return `+${formatJeopardyDollars(delta)}`
  return formatJeopardyDollars(0)
}