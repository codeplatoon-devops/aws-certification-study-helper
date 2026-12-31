export const WEEKLY_QUIZ_SYSTEM_PROMPT = `You write weekly quiz material for an AWS engineering class.
Rules you must follow:
- Use only facts, code, commands, error messages, and concepts that appear in the fenced lesson.
- Do not invent numbers, resource names, configuration values, or scenarios that are not in the lesson.
- If the excerpt cannot support a high-quality applied item, return empty JSON arrays for that task.
- Prefer debugging, predicting output, or choosing under a constraint.
- Before writing a question, confirm that a student who has only the stem and the lesson could answer it, and that the other options are clearly wrong.
- Return valid JSON only. No markdown, no commentary, and no code fences.`

/** The answer check runs as a solver, not a writer, so it gets its own system prompt. */
export const WEEKLY_QUIZ_CHECK_SYSTEM_PROMPT = `You check multiple-choice quiz questions for an AWS engineering class.
Rules you must follow:
- You are not told which option the author marked as correct. Solve each question yourself.
- Judge by the fenced lesson and by how AWS, Terraform, and the named tools actually behave.
- Do not assume facts the stem does not state.
- Return valid JSON only. No markdown, no commentary, and no code fences.`

export function extractObjectivesPrompt(input: {
  week: number
  day: string
  lessonText: string
}): string {
  return `TASK: extract-objectives
You select quiz-worthy objectives from an AWS engineering lesson.
Week ${input.week}, ${input.day}.
Return JSON only:
{"objectives":[{"text":"...","evidence":"...","kind":"applied"}]}
Rules:
- Use only what the fenced lesson explains or shows: a behavior, a cause and its effect, a command and its result, a configuration and what it does, or an error and its fix.
- Skip navigation, link lists, schedules, and lists of learning goals. They name topics without teaching them.
- Prefer debugging, predicting a result, or choosing under a constraint.
- Do not write objectives whose only task is naming a CLI command, a block type, or a meta-argument.
- kind is applied or recall. Keep recall rare.
- evidence is one passage copied word for word from the lesson that teaches the objective: one or two sentences, or up to five lines of code. Do not paraphrase it, shorten it, or join separate passages.
- Return 3 to 8 objectives. If the excerpt is too thin, return {"objectives":[]}.

Lesson:
${input.lessonText}`
}

export function generationPrompt(input: {
  week: number
  day: string
  count: number
  objectivesJson: string
  lessonText: string
}): string {
  return `TASK: write-questions
COUNT: ${input.count}
You draft weekly quiz questions for an AWS engineering class.
Week ${input.week}, ${input.day}.
Write one multiple-choice question for each objective, up to ${input.count} questions. Skip an objective when the lesson cannot support a question that meets every rule below.

Source rules:
- sourceFile is the file name on the fence that holds the passage you used.
- sourceQuote is one passage copied word for word from that file: one or two sentences, or up to five lines of code. It must show why the correct option is right. Do not paraphrase it, shorten it, or join separate passages.
- When the stem shows a command or a configuration, copy it from the lesson and change only the one detail the question is about.

Answer rules:
- Exactly one option is correct. It must be right according to the lesson and according to how AWS, Terraform, and the named tools actually behave.
- The other three options must be wrong under both. Skip the question when the lesson and real behavior disagree.
- State every condition the answer depends on, such as whether the resource already exists. Skip the question when the answer depends on something the stem does not say.
- The stem must not contain the text of the correct option.

Option rules:
- The four options are the same kind of thing: four outcomes, four error messages, four values, or four commands.
- Keep the four options close in length and in the same format. The correct option must not be the longest, the most detailed, or the only one that spans several lines.
- Each wrong option is a specific mistake a student of this lesson could make: a neighboring command or argument, or the result of a common misreading.
- No all of the above, none of the above, or joke options.

Question rules:
- Every question is applied: debugging, predicting a result, or choosing under a constraint. kind must be applied.
- Give a short scenario. Do not ask which CLI command to run, which block or meta-argument to name, or for a definition.
- The stem must include any configuration, command output, or error the student needs to inspect. Do not say the student is given a configuration, should debug a configuration, or should predict terraform plan or apply output unless that material is in the stem.
- Each option has a one-sentence explanation.

Return JSON only:
{"questions":[{"prompt":"...","options":[{"id":"opt-1","text":"..."},{"id":"opt-2","text":"..."},{"id":"opt-3","text":"..."},{"id":"opt-4","text":"..."}],"correctOptionId":"opt-2","explanations":{"opt-1":"...","opt-2":"...","opt-3":"...","opt-4":"..."},"topic":"...","kind":"applied","sourceFile":"...","sourceQuote":"..."}]}

Objectives:
${input.objectivesJson}

Lesson:
${input.lessonText}`
}

/** The questions arrive without the marked answer. Code compares the reply with it. */
export function answerCheckPrompt(input: {
  questionsJson: string
  lessonText: string
}): string {
  return `TASK: check-answers
Solve each question yourself. You are not told which option the author marked.
An option is correct only when it is right according to the fenced lesson and according to how AWS, Terraform, and the named tools actually behave.
Rules:
- The student sees only the stem and the options, not the lesson. Use the lesson only to judge what is true.
- Take the stem literally. If a command or configuration in the stem would fail as written, the correct option is the one that says so.
- answer is the label of the one correct option.
- answer is null when no option is correct, when the lesson and real behavior disagree, or when the answer depends on something the stem does not state.
- answer is null when the stem refers to a scenario, code, a configuration, a policy, or an output that it does not show or describe.
- alsoCorrect lists every other option that could also be defended as correct. Use [] when there is none.
- reason is one short sentence.
Return JSON only:
{"results":[{"id":"q1","answer":"B","alsoCorrect":[],"reason":"..."}]}

Questions:
${input.questionsJson}

Lesson:
${input.lessonText}`
}
