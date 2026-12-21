/** Anonymous vote counts keyed by displayed option index. */
export function tallyVoteCounts(
  submissions: { answerIndexes: number[] }[],
  optionCount: number,
): number[] {
  const counts = Array.from({ length: optionCount }, () => 0)
  for (const submission of submissions) {
    for (const index of submission.answerIndexes) {
      if (index >= 0 && index < counts.length) {
        counts[index] += 1
      }
    }
  }
  return counts
}