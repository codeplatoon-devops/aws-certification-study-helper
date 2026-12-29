export type CurriculumFile = {
  relativePath: string
  day: string
  included: boolean
  skipReason?: string
}

const SKIP_NAME =
  /(^|\/)([^/]*(solutions?|answer[-_ ]?keys?|answers?|instructor)[^/]*|quiz.*\.csv|.*\.csv)$/i
const SKIP_DIR = /(^|\/)(solutions?|answer[-_]?keys?|instructor[-_]?only)(\/|$)/i

export function classifyCurriculumPath(relativePath: string, day: string): CurriculumFile {
  const path = relativePath.replace(/\\/g, '/')
  if (SKIP_DIR.test(path) || SKIP_NAME.test(path)) {
    return { relativePath: path, day, included: false, skipReason: 'solutions, keys, or instructor-only' }
  }
  if (!path.includes('/')) {
    return { relativePath: path, day, included: false, skipReason: 'week root file' }
  }
  if (path.toLowerCase().endsWith('.csv')) {
    return { relativePath: path, day, included: false, skipReason: 'quiz csv' }
  }
  const allowed =
    path.toLowerCase().endsWith('.md') ||
    path.toLowerCase().endsWith('.txt') ||
    /(^|\/)readme\.md$/i.test(path)
  if (!allowed) {
    return { relativePath: path, day, included: false, skipReason: 'not a lesson or lab brief' }
  }
  return { relativePath: path, day, included: true }
}

export function stripSolutionSections(text: string): string {
  const kept: string[] = []
  let skipping = false
  for (const line of text.split(/\r?\n/)) {
    if (/^#{1,6}\s*(solution|solutions|answer key|answers)\b/i.test(line)) {
      skipping = true
      continue
    }
    if (skipping && /^#{1,6}\s/.test(line)) skipping = false
    if (!skipping) kept.push(line)
  }
  return kept.join('\n').trim()
}

export function emptyDayNotice(day: string, files: readonly CurriculumFile[]): string | null {
  const dayFiles = files.filter((file) => file.day === day)
  if (dayFiles.length === 0) return `${day} has no files`
  if (dayFiles.every((file) => !file.included)) return `${day} has no includable lesson files`
  return null
}
