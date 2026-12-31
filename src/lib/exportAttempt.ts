import type { Attempt, AttemptPayload } from '@/lib/attempts'
import {
  correctOptionText,
  formatSelectedOptions,
  isObjectiveCorrect,
  isObjectiveType,
} from '../../shared/grading.ts'
import {
  examReviewHeading,
  missingSavedExamOrder,
} from '../../shared/examReview.ts'

export function attemptToMarkdown(
  attempt: Attempt,
  payload: AttemptPayload,
): string {
  const lines: string[] = [
    `# Practice attempt`,
    '',
    `- **Scope:** ${attempt.scope}`,
    `- **Score:** ${attempt.scorePercent}%`,
    `- **Completed:** ${attempt.completedAt ?? '—'}`,
    `- **Questions:** ${attempt.questionCount}`,
    `- **MC:** ${attempt.mcCorrect}/${attempt.mcTotal}`,
  ]
  if (attempt.writtenTotal > 0) {
    lines.push(`- **Written avg:** ${attempt.writtenAvgScore ?? '—'}`)
  }
  if (attempt.usedSampleContext) {
    lines.push(`- **Context:** sample notes`)
  }
  if (payload.mode) {
    lines.push(`- **Mode:** ${payload.mode}`)
  }
  if (payload.verified) {
    lines.push(
      `- **Verified:** course-material grounding${
        payload.chapter ? ` (chapter ${payload.chapter})` : ''
      }`,
    )
  }
  lines.push('', '---', '')

  if (missingSavedExamOrder(payload.questions ?? [])) {
    lines.push(
      'This attempt was saved before exam numbers were stored. The numbers below follow the saved list, which may not match the order you saw on the exam.',
      '',
    )
  }

  const vignettes =
    payload.vignettes?.length
      ? payload.vignettes
      : payload.vignette
        ? [payload.vignette]
        : []
  for (const [i, text] of vignettes.entries()) {
    lines.push(
      vignettes.length > 1 ? `## Scenario ${i + 1}` : '## Scenario',
      '',
      text,
      '',
      '---',
      '',
    )
  }

  const gradeById = new Map(
    (payload.grades ?? []).map((g) => [g.id, g] as const),
  )

  for (const [index, q] of (payload.questions ?? []).entries()) {
    const answer = payload.answers?.[q.id] ?? ''
    const shownAnswer =
      q.type === 'multi_select'
        ? formatSelectedOptions(q.options ?? [], answer)
        : answer
    const grade = gradeById.get(q.id)
    const isObjective = isObjectiveType(q.type)
    const correct = isObjective ? isObjectiveCorrect(answer, q) : null
    const keyText = isObjective ? correctOptionText(q) : ''

    lines.push(
      `## ${examReviewHeading({
        examNumber: q.examNumber,
        index,
        total: payload.questions?.length ?? 0,
        permanentLabel: q.permanentLabel,
      })}`,
    )
    lines.push('')
    lines.push(q.stem)
    lines.push('')
    lines.push(`_Type: ${q.type.replaceAll('_', ' ')}_`)
    if (q.options?.length) {
      lines.push('')
      for (const opt of q.options) lines.push(`- ${opt}`)
    }
    lines.push('')
    lines.push(`**Your answer:** ${shownAnswer || '—'}`)
    if (isObjective) {
      if (keyText) lines.push(`**Correct:** ${keyText}`)
      lines.push(
        `**Result:** ${correct === true ? 'correct' : correct === false ? 'incorrect' : 'not scored (answer key unavailable)'}`,
      )
    }
    if (grade) {
      lines.push(`**Written score:** ${grade.score}/100 — ${grade.feedback}`)
      if (grade.pointsMissed?.length) {
        lines.push(`**Missed points:** ${grade.pointsMissed.join('; ')}`)
      }
    }
    if (q.evidenceQuote) {
      lines.push(`**Course text:** “${q.evidenceQuote}”`)
    }
    if (q.explanation) {
      lines.push('')
      lines.push(`**Explanation:** ${q.explanation}`)
    }
    lines.push('')
  }

  return lines.join('\n').trim() + '\n'
}

export async function copyText(text: string): Promise<void> {
  await navigator.clipboard.writeText(text)
}

export function downloadText(filename: string, text: string): void {
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
