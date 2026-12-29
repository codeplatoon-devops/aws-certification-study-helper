import { WEEKLY_QUIZ_CANDIDATE_COUNT } from '../../../shared/weeklyQuiz/constants.ts'

export function generationPrompt(input: {
  week: number
  day: string
  sourceFile: string
  lessonText: string
}): string {
  const excerpt = input.lessonText.slice(0, 12_000)
  return `You draft weekly quiz questions for an AWS engineering class.
Week ${input.week}, ${input.day}, source ${input.sourceFile}.
Write 1 applied multiple-choice question. Stop after ${WEEKLY_QUIZ_CANDIDATE_COUNT} candidates for the week.
Rules:
- Four options, one correct answer.
- No all of the above, none of the above, or joke options.
- Prefer debugging, predicting output, or choosing under a constraint.
- Each wrong option is a real misconception and has a one-sentence explanation.
- Return JSON only: {"questions":[{"prompt":"...","options":[{"id":"opt-1","text":"..."},{"id":"opt-2","text":"..."},{"id":"opt-3","text":"..."},{"id":"opt-4","text":"..."}],"correctOptionId":"opt-2","explanations":{"opt-1":"...","opt-2":"...","opt-3":"...","opt-4":"..."},"topic":"..."}]}

Lesson:
${excerpt}`
}

export function reviewPrompt(questionJson: string): string {
  return `Flag weak or unsupported quiz questions. Never approve or reject.
Return JSON only: {"flags":["reason"]}
Question:
${questionJson}`
}
