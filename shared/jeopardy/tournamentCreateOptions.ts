export const TOURNAMENT_ADVANCE_PER_ROOM_MIN = 1
export const TOURNAMENT_ADVANCE_PER_ROOM_MAX = 10
export const TOURNAMENT_ADVANCE_PER_ROOM_DEFAULT = 2

export const TOURNAMENT_ROOM_COUNT_MIN = 1
export const TOURNAMENT_ROOM_COUNT_MAX = 12
export const TOURNAMENT_ROOM_COUNT_DEFAULT = 4

export function normalizeTournamentAdvancePerRoom(value: number): number {
  const n = Math.floor(Number.isFinite(value) ? value : TOURNAMENT_ADVANCE_PER_ROOM_DEFAULT)
  return Math.min(
    TOURNAMENT_ADVANCE_PER_ROOM_MAX,
    Math.max(TOURNAMENT_ADVANCE_PER_ROOM_MIN, n),
  )
}

export function normalizeTournamentRoomCount(value: number): number {
  const n = Math.floor(Number.isFinite(value) ? value : TOURNAMENT_ROOM_COUNT_DEFAULT)
  return Math.min(TOURNAMENT_ROOM_COUNT_MAX, Math.max(TOURNAMENT_ROOM_COUNT_MIN, n))
}