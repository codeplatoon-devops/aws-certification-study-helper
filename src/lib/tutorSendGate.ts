export type TutorSendDecision =
  | { action: 'ignore' }
  | { action: 'restore'; text: string }
  | { action: 'send'; text: string }

/**
 * Chat UI empties the composer before `messageSend`. A refused send has to
 * put the text back, or the prompt is gone.
 */
export function decideTutorSend(
  rawText: string,
  busy: boolean,
  contextLoading: boolean,
): TutorSendDecision {
  const text = rawText.trim()
  if (!text) return { action: 'ignore' }
  if (busy || contextLoading) return { action: 'restore', text }
  return { action: 'send', text }
}

/** A reply may change the open transcript only if the student has not left it. */
export function transcriptStillOpen(requestView: number, openView: number): boolean {
  return requestView === openView
}

type DraftField = HTMLElement

export function restoreChatDraft(
  root: ParentNode | null | undefined,
  text: string,
): boolean {
  const area = root?.querySelector<DraftField>('.e-chat-textarea')
  if (!area) return false
  area.innerText = text
  area.dispatchEvent(new Event('input', { bubbles: true }))
  return true
}

export function readChatDraft(
  root: ParentNode | null | undefined,
): string {
  const area = root?.querySelector<HTMLElement>('.e-chat-textarea')
  if (!area) return ''
  return (area.innerText ?? '').trim()
}

export function lockChatComposer(
  root: ParentNode | null | undefined,
  locked: boolean,
) {
  const area = root?.querySelector('.e-chat-textarea')
  if (!area) return
  area.setAttribute('contenteditable', locked ? 'false' : 'true')
  if (locked) area.setAttribute('aria-disabled', 'true')
  else area.removeAttribute('aria-disabled')
}

export type TutorCopyResult = 'copied' | 'empty' | 'failed'

/** Copy the message text. Callers set `cancel` so Chat UI does not also copy and show a tick. */
export async function copyTutorMessage(
  text: string | null | undefined,
  write: (value: string) => Promise<void> = (value) =>
    navigator.clipboard.writeText(value),
): Promise<TutorCopyResult> {
  const value = text?.trim() ?? ''
  if (!value) return 'empty'
  try {
    await write(value)
    return 'copied'
  } catch {
    return 'failed'
  }
}

export function formatMessageStamp(
  value: Date | string | null | undefined,
): string | null {
  if (value == null || value === '') return null
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return date.toLocaleString()
}
