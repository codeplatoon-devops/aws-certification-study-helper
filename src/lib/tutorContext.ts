const MAX_CONTEXT_CHARS = 28000

/** Citation pointer for the model. The full summary travels in studentContext. */
export function studentFocusBlock(sourceId: string | null): string {
  if (!sourceId) {
    return '### Tool: get_student_focus\nNo profile check-ins yet.'
  }
  return `### Tool: get_student_focus\n[${sourceId}]\nStudent progress, check-ins, and earlier chats are in the personalization block. Do not invent course facts from the profile.`
}

export function joinTutorContext(focusBlock: string, courseBlocks: string[]): string {
  return [focusBlock, ...courseBlocks].join('\n\n---\n\n').slice(0, MAX_CONTEXT_CHARS)
}
