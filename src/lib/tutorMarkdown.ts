/**
 * Small, safe markdown subset for tutor replies (no HTML passthrough).
 * Supports headings, bold/italic, inline code, lists, paragraphs, and https links.
 */

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function formatInline(text: string): string {
  let out = escapeHtml(text)
  out = out.replace(
    /\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noreferrer" class="underline underline-offset-2">$1</a>',
  )
  out = out.replace(/`([^`]+)`/g, '<code class="bg-muted rounded px-1 text-[0.9em]">$1</code>')
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  // Single-asterisk italics after bold so **x** is not eaten as italic.
  out = out.replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
  return out
}

/**
 * Convert tutor markdown to HTML. Unknown HTML in the source is escaped.
 */
export function tutorMarkdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const blocks: string[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i] ?? ''
    if (!line.trim()) {
      i += 1
      continue
    }

    const heading = /^(#{1,3})\s+(.+)$/.exec(line)
    if (heading) {
      const level = heading[1]!.length
      const tag = level === 1 ? 'h3' : level === 2 ? 'h4' : 'h5'
      blocks.push(
        `<${tag} class="mt-2 font-semibold tracking-tight first:mt-0">${formatInline(heading[2]!)}</${tag}>`,
      )
      i += 1
      continue
    }

    if (/^[-*]\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^[-*]\s+/.test(lines[i] ?? '')) {
        items.push(`<li>${formatInline((lines[i] ?? '').replace(/^[-*]\s+/, ''))}</li>`)
        i += 1
      }
      blocks.push(`<ul class="my-2 list-disc space-y-1 pl-5">${items.join('')}</ul>`)
      continue
    }

    if (/^\d+\.\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i] ?? '')) {
        items.push(`<li>${formatInline((lines[i] ?? '').replace(/^\d+\.\s+/, ''))}</li>`)
        i += 1
      }
      blocks.push(`<ol class="my-2 list-decimal space-y-1 pl-5">${items.join('')}</ol>`)
      continue
    }

    const para: string[] = [line]
    i += 1
    while (
      i < lines.length &&
      (lines[i] ?? '').trim() &&
      !/^(#{1,3})\s+/.test(lines[i] ?? '') &&
      !/^[-*]\s+/.test(lines[i] ?? '') &&
      !/^\d+\.\s+/.test(lines[i] ?? '')
    ) {
      para.push(lines[i] ?? '')
      i += 1
    }
    // Keep soft line breaks (quiz A–D choices, short labeled lines) instead of
    // collapsing them into a single wrapped paragraph.
    blocks.push(
      `<p class="my-2 leading-relaxed first:mt-0 last:mb-0">${para
        .map((row) => formatInline(row))
        .join('<br>')}</p>`,
    )
  }

  return blocks.join('') || `<p class="my-2">${formatInline(markdown)}</p>`
}
