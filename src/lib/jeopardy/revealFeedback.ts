/** Whether the viewer earned points on the round being revealed (null = no feedback sound). */
export function revealOutcomeForViewer(input: {
  viewerRole?: string
  mySubmissionStatus?: string
  myAnswer: number[] | null
  correctDisplayedIndexes: readonly number[] | undefined
}): 'correct' | 'wrong' | null {
  if (input.viewerRole !== 'player') return null
  if (input.mySubmissionStatus === 'watching') return null
  const correct = input.correctDisplayedIndexes
  if (!correct?.length) return null
  const mine = [...(input.myAnswer ?? [])].sort((a, b) => a - b)
  const key = [...correct].sort((a, b) => a - b)
  if (mine.length === 0) return 'wrong'
  const match =
    mine.length === key.length && mine.every((value, index) => value === key[index])
  return match ? 'correct' : 'wrong'
}