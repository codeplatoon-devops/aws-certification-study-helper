/** Which extracted objectives the writer sees first. */

export type QuizObjective = {
  text: string
  kind: string
  sourceFile: string
}

/**
 * 0 for lessons and labs, 1 for other material, 2 for README files.
 * README files are overview and index pages: they name topics without teaching them.
 */
export function sourceTier(relativePath: string): 0 | 1 | 2 {
  const path = relativePath.toLowerCase()
  if (/(^|\/)readme\.md$/.test(path)) return 2
  if (/\/(lessons?|labs?)\//.test(path)) return 0
  return 1
}

/**
 * Applied objectives only, each once, lessons and labs first.
 * Within a rank the files take turns, so one long file cannot crowd out the rest.
 * README objectives are used only when no other file has any: a README gives
 * the writer a list of goals and nothing to build a question from.
 */
export function orderObjectives<T extends QuizObjective>(objectives: readonly T[]): T[] {
  const seen = new Set<string>()
  const tiers: Array<Map<string, T[]>> = [new Map(), new Map(), new Map()]
  for (const objective of objectives) {
    const kind = objective.kind.toLowerCase()
    if (kind === 'recall' || kind === 'simple-recall') continue
    const key = `${objective.sourceFile}::${objective.text.toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    const byFile = tiers[sourceTier(objective.sourceFile)]
    byFile.set(objective.sourceFile, [...(byFile.get(objective.sourceFile) ?? []), objective])
  }
  if (tiers[0].size > 0 || tiers[1].size > 0) tiers[2].clear()
  const ordered: T[] = []
  for (const byFile of tiers) {
    const queues = [...byFile.values()]
    for (let turn = 0; queues.some((queue) => turn < queue.length); turn += 1) {
      for (const queue of queues) {
        if (turn < queue.length) ordered.push(queue[turn])
      }
    }
  }
  return ordered
}
