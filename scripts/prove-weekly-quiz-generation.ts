/**
 * Local Week generation proof. Reads a local AICO checkout, calls Bedrock,
 * and writes a gitignored summary under study-materials/. Does not upload
 * curriculum or commit lesson text. The summary lists the kept questions with
 * their source quotes and every draft the checks dropped, with the reason.
 *
 *   AWS_PROFILE=codeplatoon node --experimental-strip-types \
 *     scripts/prove-weekly-quiz-generation.ts \
 *     --source /path/to/aico --week 7
 */
import { execSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { WEEKLY_QUIZ_MODEL_ID } from '../shared/weeklyQuiz/constants.ts'
import { classifyCurriculumPath } from '../shared/weeklyQuiz/curriculumSelect.ts'
import { sourceTier } from '../shared/weeklyQuiz/objectiveSelect.ts'
import { optionShapeProblem } from '../shared/weeklyQuiz/questionRules.ts'
import { quoteInText } from '../shared/weeklyQuiz/sourceQuote.ts'
import { memoryWeeklyQuizStore } from '../amplify/functions/shared/weeklyQuizStore/memoryStore.ts'
import { dayStatuses } from '../amplify/functions/shared/weeklyQuizStore/records.ts'
import { converseText } from '../amplify/functions/weekly-quiz-generate/bedrock.ts'
import { runGenerationJob, type DroppedDraft } from '../amplify/functions/weekly-quiz-generate/runJob.ts'

process.env.WEEKLY_QUIZ_STORE = 'memory'

function arg(name: string, fallback?: string): string {
  const index = process.argv.indexOf(name)
  if (index >= 0 && process.argv[index + 1]) return process.argv[index + 1]
  if (fallback) return fallback
  throw new Error(`${name} is required`)
}

function walk(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else out.push(full)
  }
  return out
}

const week = Number(arg('--week', '7'))
const source = arg('--source')
const yaml = readFileSync(join(source, 'curriculum-navigation/config/curriculum.yaml'), 'utf8')
const weekDirMatch = yaml.match(new RegExp(`- id: ${week}\\n    directory: ([^\\n]+)`))
if (!weekDirMatch) throw new Error(`Week ${week} is missing from curriculum.yaml`)
const weekDirName = weekDirMatch[1].trim()
const moduleDirs = [
  'Module01-Systems',
  'Module02-IaC',
  'Module03-CICD',
  'Module04-Sagemaker',
  'Module05-Bedrock',
  'Module06-Capstone',
]
const weekRoot = moduleDirs
  .map((moduleDir) => join(source, moduleDir, weekDirName))
  .find((candidate) => {
    try {
      return statSync(candidate).isDirectory()
    } catch {
      return false
    }
  })
if (!weekRoot) throw new Error(`Could not find ${weekDirName}`)

let commit = ''
try {
  commit = execSync('git rev-parse --short HEAD', { cwd: source, encoding: 'utf8' }).trim()
} catch {
  commit = 'unknown'
}
process.env.CURRICULUM_COMMIT = commit

memoryWeeklyQuizStore.reset()
const dayDirs = readdirSync(weekRoot).filter((name) => statSync(join(weekRoot, name)).isDirectory())
let included = 0
for (const dayDir of dayDirs) {
  for (const file of walk(join(weekRoot, dayDir))) {
    const relativePath = `${dayDir}/${relative(join(weekRoot, dayDir), file)}`
    const classified = classifyCurriculumPath(relativePath, dayDir)
    if (!classified.included) continue
    memoryWeeklyQuizStore.curriculumFiles.set(
      `foxtrot/${week}/${relativePath}`,
      readFileSync(file, 'utf8'),
    )
    included += 1
  }
}

const jobId = `proof-week-${week}`
memoryWeeklyQuizStore.jobs.set(jobId, {
  id: jobId,
  cohortId: 'foxtrot',
  week,
  status: 'queued',
  daysJson: '[]',
  tokenUse: 0,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
})

let calls = 0
let inputTokens = 0
let outputTokens = 0
const byTask: Record<string, { calls: number; inputTokens: number; outputTokens: number }> = {}
const drops: DroppedDraft[] = []
const started = Date.now()
await runGenerationJob(
  { jobId, week, cohortId: 'foxtrot' },
  async (prompt, system) => {
    const reply = await converseText(prompt, system)
    const task = (byTask[prompt.match(/^TASK: (\S+)/)?.[1] ?? 'unknown'] ??= {
      calls: 0,
      inputTokens: 0,
      outputTokens: 0,
    })
    calls += 1
    task.calls += 1
    inputTokens += reply.inputTokens
    task.inputTokens += reply.inputTokens
    outputTokens += reply.outputTokens
    task.outputTokens += reply.outputTokens
    return reply
  },
  { onDrop: (dropped) => drops.push(dropped) },
)
const elapsedMs = Date.now() - started
const job = memoryWeeklyQuizStore.jobs.get(jobId)
const questions = [...memoryWeeklyQuizStore.questions.values()]
const active = questions.filter((question) => question.status !== 'rejected')

// Check the kept questions again, against the files on disk rather than the generator's copy.
const checkFailures: Array<{ id: string; problem: string }> = []
for (const question of active) {
  let fileText = ''
  try {
    fileText = readFileSync(join(weekRoot, question.sourceFile), 'utf8')
  } catch {
    checkFailures.push({ id: question.id, problem: 'source file is not on disk' })
    continue
  }
  if (!quoteInText(question.sourceQuote ?? '', fileText)) {
    checkFailures.push({ id: question.id, problem: 'source quote is not in the file on disk' })
  }
  const shape = optionShapeProblem(question.options, question.correctOptionId)
  if (shape) checkFailures.push({ id: question.id, problem: shape })
}

const tierNames = ['lesson or lab', 'other material', 'README'] as const
const countBy = (values: readonly string[]) =>
  Object.fromEntries([...new Set(values)].map((value) => [value, values.filter((row) => row === value).length]))
const summary = {
  week,
  weekDirName,
  commit,
  model: process.env.WEEKLY_QUIZ_MODEL?.trim() || WEEKLY_QUIZ_MODEL_ID,
  includedFiles: included,
  jobStatus: job?.status,
  jobError: job?.error,
  tokenUse: job?.tokenUse ?? 0,
  inputTokens,
  outputTokens,
  estimatedCostUsd:
    (inputTokens / 1000) * 0.0008 + (outputTokens / 1000) * 0.0032,
  modelCalls: calls,
  byTask,
  elapsedMs,
  candidates: active.length,
  rejected: questions.length - active.length,
  byDay: Object.fromEntries(
    [...new Set(questions.map((question) => question.day))].map((day) => [
      day,
      active.filter((question) => question.day === day).length,
    ]),
  ),
  days: job ? dayStatuses(job) : [],
  sourceKinds: countBy(active.map((question) => tierNames[sourceTier(question.sourceFile)])),
  sourceFiles: new Set(active.map((question) => question.sourceFile)).size,
  dropped: countBy(drops.map((dropped) => dropped.reason)),
  checkFailures,
  flags: Object.fromEntries(
    [...new Set(active.flatMap((question) => question.flags))].map((flag) => [
      flag,
      active.filter((question) => question.flags.includes(flag)).length,
    ]),
  ),
  questions: active.map((question) => ({
    id: question.id,
    day: question.day,
    sourceFile: question.sourceFile,
    sourceQuote: question.sourceQuote,
    topic: question.topic,
    flags: question.flags,
    prompt: question.prompt,
    options: question.options,
    correctOptionId: question.correctOptionId,
    explanations: question.explanations,
  })),
  // Saved, then rejected when the week was balanced. The flag says why.
  rejectedQuestions: questions
    .filter((question) => question.status === 'rejected')
    .map((question) => ({ day: question.day, flags: question.flags, prompt: question.prompt })),
  droppedDrafts: drops,
}

mkdirSync('study-materials', { recursive: true })
const outPath = `study-materials/weekly-quiz-week-${week}-proof.json`
writeFileSync(outPath, JSON.stringify(summary, null, 2))
console.log(
  JSON.stringify({
    event: 'proof',
    outPath,
    week,
    model: summary.model,
    jobStatus: summary.jobStatus,
    jobError: summary.jobError,
    candidates: summary.candidates,
    byDay: summary.byDay,
    sourceKinds: summary.sourceKinds,
    sourceFiles: summary.sourceFiles,
    dropped: summary.dropped,
    checkFailures: summary.checkFailures,
    byTask: summary.byTask,
    tokenUse: summary.tokenUse,
    inputTokens: summary.inputTokens,
    outputTokens: summary.outputTokens,
    estimatedCostUsd: summary.estimatedCostUsd,
    modelCalls: summary.modelCalls,
    elapsedMs: summary.elapsedMs,
  }),
)
const daysWithQuestions = new Set(active.map((question) => question.day))
const missingDays = [...new Set([...memoryWeeklyQuizStore.curriculumFiles.keys()].map((key) => key.split('/')[2]).filter(Boolean))].filter(
  (day) => !daysWithQuestions.has(day),
)
const recallCount = active.filter((question) => question.flags.includes('simple-recall')).length
if (
  job?.status !== 'ready' ||
  active.length < 12 ||
  missingDays.length > 0 ||
  recallCount > Math.floor(active.length * 0.2) ||
  checkFailures.length > 0
) {
  process.exitCode = 1
}
