/** Points and streak delta after REVEAL (not tiebreaker). */
export function mainRoundRevealOutcome(input: {
  correct: boolean
  submitted: boolean
  /** Dollar clue value for this round (e.g. 100–1000). Wrong answers never deduct. */
  clueValue: number
  currentStreak: number
  bestStreak: number
}): {
  pointsAwarded: number
  scoreDelta: number
  currentStreak: number
  bestStreak: number
  lastRoundDelta: number
} {
  if (!input.submitted || !input.correct) {
    return {
      pointsAwarded: 0,
      scoreDelta: 0,
      currentStreak: 0,
      bestStreak: input.bestStreak,
      lastRoundDelta: 0,
    }
  }
  const pointsAwarded = input.clueValue
  const currentStreak = input.currentStreak + 1
  const bestStreak = Math.max(input.bestStreak, currentStreak)
  return {
    pointsAwarded,
    scoreDelta: pointsAwarded,
    currentStreak,
    bestStreak,
    lastRoundDelta: pointsAwarded,
  }
}

/** Tiebreaker rounds never change score or streak. */
export function tiebreakerRevealOutcome(existing: {
  currentStreak: number
  bestStreak: number
}): {
  pointsAwarded: number
  scoreDelta: number
  currentStreak: number
  bestStreak: number
  lastRoundDelta: number
} {
  return {
    pointsAwarded: 0,
    scoreDelta: 0,
    currentStreak: existing.currentStreak,
    bestStreak: existing.bestStreak,
    lastRoundDelta: 0,
  }
}

export function voidRoundParticipantPatch(existing: {
  currentStreak: number
  bestStreak: number
}): {
  pointsAwarded: number
  scoreDelta: number
  currentStreak: number
  bestStreak: number
  lastRoundDelta: number
} {
  return {
    pointsAwarded: 0,
    scoreDelta: 0,
    currentStreak: existing.currentStreak,
    bestStreak: existing.bestStreak,
    lastRoundDelta: 0,
  }
}