/** Stand-in for Bedrock in memory mode and unit tests. Every draft's correct option is KEY_TEXT. */

const KEY_TEXT = 'Force-new attributes'

let sequence = 0

export function resetMemoryGenerateModel(): void {
  sequence = 0
}

/** The file name and first line of the first fenced lesson in a prompt. */
function firstLesson(prompt: string): { sourceFile: string; line: string } {
  const match = prompt.match(/<<<LESSON file="([^"]+)">>>\n([\s\S]*?)\n<<<END LESSON>>>/)
  const line = (match?.[2] ?? '').split('\n').find((row) => row.trim())?.trim() ?? ''
  return { sourceFile: match?.[1] ?? 'lesson.md', line }
}

export async function memoryGenerateModel(
  prompt: string,
  _system?: string,
): Promise<{ text: string; tokens: number }> {
  if (prompt.includes('TASK: extract-objectives')) {
    const { sourceFile, line } = firstLesson(prompt)
    return {
      text: JSON.stringify({
        objectives: Array.from({ length: 20 }, (_, index) => ({
          text: `Check force-new attributes before replacing a subnet in scenario ${index + 1}.`,
          evidence: line,
          kind: 'applied',
          sourceFile,
        })),
      }),
      tokens: 8,
    }
  }
  if (prompt.includes('TASK: check-answers')) {
    const shown = JSON.parse(
      prompt.split('\nQuestions:\n')[1]?.split('\n\nLesson:')[0] ?? '[]',
    ) as Array<{ id: string; options: Array<{ label: string; text: string }> }>
    return {
      text: JSON.stringify({
        results: shown.map((question) => ({
          id: question.id,
          answer: question.options.find((option) => option.text === KEY_TEXT)?.label ?? null,
          alsoCorrect: [],
        })),
      }),
      tokens: 6,
    }
  }
  const count = Number(prompt.match(/COUNT: (\d+)/)?.[1] ?? 1)
  if (count <= 0) return { text: JSON.stringify({ questions: [] }), tokens: 4 }
  const { sourceFile, line } = firstLesson(prompt)
  const questions = Array.from({ length: count }, () => {
    sequence += 1
    return {
      prompt: `A plan wants to replace a subnet in scenario ${sequence}. What is the first check?`,
      options: [
        { id: 'opt-1', text: 'The lock table' },
        { id: 'opt-2', text: KEY_TEXT },
        { id: 'opt-3', text: 'The region label' },
        { id: 'opt-4', text: 'The provider pin' },
      ],
      correctOptionId: 'opt-2',
      explanations: {
        'opt-1': 'Locks stop concurrent applies.',
        'opt-2': 'Force-new attributes replace resources.',
        'opt-3': 'The region stays unless changed.',
        'opt-4': 'A pin change does not replace by itself.',
      },
      topic: 'plan',
      kind: 'applied',
      sourceFile,
      sourceQuote: line,
    }
  })
  return { text: JSON.stringify({ questions }), tokens: 10 }
}
