import { WEEKLY_QUIZ_CANDIDATE_COUNT, WEEKLY_QUIZ_CHUNK_CHARS } from './constants.ts'

export type LessonChunk = {
  sourceFile: string
  text: string
}

export function dayCandidateQuota(
  dayCount: number,
  total = WEEKLY_QUIZ_CANDIDATE_COUNT,
): number {
  if (dayCount <= 0) return total
  return Math.max(1, Math.ceil(total / dayCount))
}

export function fenceLesson(sourceFile: string, text: string): string {
  return `<<<LESSON file="${sourceFile}">>>\n${text.trim()}\n<<<END LESSON>>>`
}

export function chunkLesson(
  sourceFile: string,
  text: string,
  maxChars = WEEKLY_QUIZ_CHUNK_CHARS,
): LessonChunk[] {
  const trimmed = text.trim()
  if (!trimmed) return []
  if (trimmed.length <= maxChars) return [{ sourceFile, text: trimmed }]

  const sections = trimmed.split(/(?=^#{1,6}\s)/m)
  const chunks: LessonChunk[] = []
  let current = ''
  for (const section of sections) {
    if (!section.trim()) continue
    if (current && current.length + section.length > maxChars) {
      chunks.push({ sourceFile, text: current.trim() })
      current = section
      continue
    }
    if (section.length > maxChars) {
      if (current.trim()) {
        chunks.push({ sourceFile, text: current.trim() })
        current = ''
      }
      for (let i = 0; i < section.length; i += maxChars) {
        chunks.push({ sourceFile, text: section.slice(i, i + maxChars).trim() })
      }
      continue
    }
    current += section
  }
  if (current.trim()) chunks.push({ sourceFile, text: current.trim() })
  return chunks.filter((chunk) => chunk.text.length > 0)
}

export function assembleDayLesson(
  files: ReadonlyArray<{ relativePath: string; text: string }>,
): string {
  return files
    .filter((file) => file.text.trim())
    .map((file) => fenceLesson(file.relativePath, file.text))
    .join('\n\n')
}
