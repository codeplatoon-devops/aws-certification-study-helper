import {
  WEEKLY_QUIZ_CANDIDATE_COUNT,
  WEEKLY_QUIZ_OVER_ASK,
  WEEKLY_QUIZ_RUN_BUDGET_MS,
  WEEKLY_QUIZ_WRITE_ROUNDS,
} from '../../../shared/weeklyQuiz/constants.ts'
import { answerVerdicts, blindQuestions } from '../../../shared/weeklyQuiz/answerCheck.ts'
import {
  duplicateRejectIds,
  recallRejectIds,
  surplusRecallRejectIds,
  weekGenerationReady,
} from '../../../shared/weeklyQuiz/candidateBalance.ts'
import { classifyCurriculumPath, stripSolutionSections } from '../../../shared/weeklyQuiz/curriculumSelect.ts'
import {
  assembleDayLesson,
  chunkLesson,
  dayCandidateQuota,
} from '../../../shared/weeklyQuiz/lessonChunks.ts'
import { orderObjectives } from '../../../shared/weeklyQuiz/objectiveSelect.ts'
import {
  optionShapeProblem,
  parseModelJson,
  refersToMissingMaterial,
  validateDraftQuestion,
} from '../../../shared/weeklyQuiz/questionRules.ts'
import { quoteInText, quoteSpan } from '../../../shared/weeklyQuiz/sourceQuote.ts'
import type { WeeklyQuizQuestion } from '../../../shared/weeklyQuiz/types.ts'
import { newId } from '../shared/weeklyQuizStore/ids.ts'
import { dayStatuses, type WeeklyQuizQuestionRow } from '../shared/weeklyQuizStore/records.ts'
import {
  getJob,
  getQuestion,
  listCurriculumObjects,
  listQuestions,
  putJob,
  putQuestion,
  readCurriculumObject,
} from '../shared/weeklyQuizStore/store.ts'
import { converseText } from './bedrock.ts'
import {
  logGenerateError,
  logGenerateEvent,
  metricGenerationBedrockFailed,
  metricGenerationJobFailed,
  metricGenerationLatency,
} from './observability.ts'
import {
  answerCheckPrompt,
  extractObjectivesPrompt,
  generationPrompt,
  WEEKLY_QUIZ_CHECK_SYSTEM_PROMPT,
  WEEKLY_QUIZ_SYSTEM_PROMPT,
} from './prompt.ts'

export type GenerateEvent = {
  jobId: string
  week: number
  cohortId: string
  retryDay?: string
  regenerateQuestionId?: string
}

export type DroppedDraft = { day: string; reason: string; draft: unknown }

export type GenerateOptions = {
  /** Clock for the time budget. */
  now?: () => number
  /** Called for each draft the checks drop. The local proof uses it to list them. */
  onDrop?: (drop: DroppedDraft) => void
}

type ModelFn = (
  prompt: string,
  system?: string,
) => Promise<{
  text: string
  tokens: number
  inputTokens?: number
  outputTokens?: number
}>

type Run = {
  event: GenerateEvent
  model: ModelFn
  now: () => number
  /** No model call starts after this time. */
  deadline: number
  onDrop?: (drop: DroppedDraft) => void
}

/** True once the run's time budget is spent. A call already in flight is allowed to finish. */
function outOfTime(run: Run): boolean {
  return run.now() > run.deadline
}

function tokensFromError(error: unknown): number {
  if (error && typeof error === 'object' && 'tokens' in error) {
    const tokens = (error as { tokens?: unknown }).tokens
    if (typeof tokens === 'number') return tokens
  }
  return 0
}

/** The error for a reply that could not be read as JSON, with the tokens the reply cost. */
function notJson(tokens: number): Error {
  return Object.assign(new Error('model reply was not JSON'), { tokens })
}

async function askJson(
  run: Run,
  prompt: string,
  system = WEEKLY_QUIZ_SYSTEM_PROMPT,
): Promise<{ parsed: unknown; tokens: number }> {
  const first = await run.model(prompt, system)
  try {
    return { parsed: parseModelJson(first.text), tokens: first.tokens }
  } catch {
    // Asking again is a second model call, so it gives way to the time budget.
    if (outOfTime(run)) throw notJson(first.tokens)
  }
  const retry = await run.model(
    `${prompt}\n\nYour previous reply was not valid JSON. Return JSON only.`,
    system,
  )
  try {
    return { parsed: parseModelJson(retry.text), tokens: first.tokens + retry.tokens }
  } catch {
    throw notJson(first.tokens + retry.tokens)
  }
}

/** The list under `key` in a parsed model reply, or an empty list. */
function listUnder(parsed: unknown, key: string): unknown[] {
  const value = (parsed as Record<string, unknown> | null)?.[key]
  return Array.isArray(value) ? value : []
}

type IncludedFile = {
  key: string
  relativePath: string
  day: string
  included: boolean
}

type LessonFile = { relativePath: string; text: string }

type Objective = {
  text: string
  evidence: string
  kind: string
  sourceFile: string
  /** The chunk the objective was read from. */
  lessonText: string
}

/** One day's lesson text and the objectives not yet offered to the writer. */
type DayPlan = {
  lessonFiles: LessonFile[]
  pool: Objective[]
  offered: number
  skippedObjectives: number
  dropped: Record<string, number>
}

type DraftQuestion = Omit<WeeklyQuizQuestion, 'id' | 'status'>

type DayInput = {
  run: Run
  jobDays: () => ReturnType<typeof dayStatuses>
  setDays: (rows: ReturnType<typeof dayStatuses>) => Promise<void>
  day: string
  files: IncludedFile[]
  quota: number
  plans: Map<string, DayPlan>
  rounds: number
}

export async function runGenerationJob(
  event: GenerateEvent,
  model: ModelFn = converseText,
  options: GenerateOptions = {},
): Promise<void> {
  const now = options.now ?? Date.now
  const started = now()
  const run: Run = {
    event,
    model,
    now,
    deadline: started + WEEKLY_QUIZ_RUN_BUDGET_MS,
    onDrop: options.onDrop,
  }
  const job = await getJob(event.jobId)
  if (!job) throw new Error('job not found')
  job.status = 'running'
  job.updatedAt = new Date().toISOString()
  await putJob(job)

  const included = await loadIncludedFiles(event.cohortId, event.week)
  const days = [...new Set(included.map((file) => file.day))]
  if (event.retryDay && !days.includes(event.retryDay)) days.push(event.retryDay)
  const existingQuestions = (await listQuestions()).filter((question) => question.week === event.week)
  job.daysJson = JSON.stringify(
    days.map((day) => ({
      day,
      status:
        event.retryDay && day !== event.retryDay
          ? existingQuestions.some(
              (question) => question.day === day && question.status !== 'rejected',
            )
            ? ('ready' as const)
            : ('queued' as const)
          : ('queued' as const),
    })),
  )
  await putJob(job)

  let tokenUse = job.tokenUse ?? 0
  try {
    if (event.regenerateQuestionId) {
      const regenerated = await regenerateOne(run, included)
      tokenUse += regenerated.tokens
      if (regenerated.replacementId) {
        await swapInReplacement(event, event.regenerateQuestionId, regenerated.replacementId)
      }
    } else {
      const quota = dayCandidateQuota(days.length)
      const plans = new Map<string, DayPlan>()
      const targetDays = days.filter((day) => !event.retryDay || day === event.retryDay)
      const dayInput = (day: string, rounds: number): DayInput => ({
        run,
        jobDays: () => dayStatuses(job),
        setDays: async (rows) => {
          job.daysJson = JSON.stringify(rows)
          job.tokenUse = tokenUse
          job.updatedAt = new Date().toISOString()
          await putJob(job)
        },
        day,
        files: included.filter((file) => file.day === day),
        quota,
        plans,
        rounds,
      })
      const activeInWeek = async () =>
        (await listQuestions()).filter(
          (question) => question.week === event.week && question.status !== 'rejected',
        )
      // The week is balanced only after a pass that added questions.
      let known = existingQuestions.filter((question) => question.status !== 'rejected').length
      for (const day of targetDays) {
        tokenUse += await generateDay(dayInput(day, WEEKLY_QUIZ_WRITE_ROUNDS))
      }
      if ((await activeInWeek()).length > known) await balanceWeek(event)
      // Balancing and the checks can leave a day short. Give it one more round.
      const balanced = await activeInWeek()
      known = balanced.length
      const shortDays = targetDays.filter(
        (day) =>
          balanced.filter((question) => question.day === day).length < quota &&
          (plans.get(day)?.pool.length ?? 0) > 0,
      )
      for (const day of shortDays) {
        if (outOfTime(run)) break
        tokenUse += await generateDay(dayInput(day, 1))
      }
      if ((await activeInWeek()).length > known) await balanceWeek(event)
    }

    const questions = (await listQuestions()).filter((question) => question.week === event.week)
    if (event.regenerateQuestionId) {
      const replaced = questions.some(
        (question) => question.jobId === event.jobId && question.status === 'draft',
      )
      job.status = replaced ? 'ready' : 'failed'
      job.error = replaced ? undefined : 'regenerated question was not valid'
    } else {
      const ready = weekGenerationReady({
        daysWithFiles: days,
        questions,
      })
      if (ready.ok) {
        job.status = 'ready'
        job.error = undefined
      } else {
        job.status = 'failed'
        job.error = ready.reason
      }
    }
    if (questions.filter((question) => question.status !== 'rejected').length < WEEKLY_QUIZ_CANDIDATE_COUNT) {
      logGenerateEvent({
        action: 'candidates',
        outcome: `only-${questions.filter((question) => question.status !== 'rejected').length}`,
        week: event.week,
      })
    }
  } catch (error) {
    job.status = 'failed'
    job.error = error instanceof Error ? error.message : 'generation failed'
    metricGenerationJobFailed()
    logGenerateError('job', error)
  }
  job.tokenUse = tokenUse
  job.updatedAt = new Date().toISOString()
  await putJob(job)
  metricGenerationLatency(now() - started)
}

async function loadIncludedFiles(cohortId: string, week: number): Promise<IncludedFile[]> {
  const objects = await listCurriculumObjects(cohortId, week)
  return objects
    .map((object) => {
      const day = object.relativePath.includes('/')
        ? object.relativePath.split('/')[0]
        : 'root'
      return { ...object, ...classifyCurriculumPath(object.relativePath, day) }
    })
    .filter((file) => file.included)
}

async function generateDay(input: DayInput): Promise<number> {
  const { run, day, quota } = input
  const { event } = run
  await input.setDays(
    input.jobDays().map((row) => (row.day === day ? { ...row, status: 'running' as const } : row)),
  )

  const activeCount = async () =>
    (await listQuestions()).filter(
      (question) =>
        question.week === event.week && question.day === day && question.status !== 'rejected',
    ).length
  if ((await activeCount()) >= quota) {
    await markDay(input, 'ready')
    return 0
  }

  let tokens = 0
  // True when the time budget, not the lesson or the model, left this day's work undone.
  let cutShort = false
  let plan = input.plans.get(day)
  if (!plan && outOfTime(run)) {
    // Nothing is read and no model is called for a day the budget never reached.
    cutShort = true
  } else if (!plan) {
    const lessonFiles: LessonFile[] = []
    for (const file of input.files) {
      const text = stripSolutionSections(await readCurriculumObject(file.key))
      if (text.trim()) lessonFiles.push({ relativePath: file.relativePath, text })
    }
    if (lessonFiles.length === 0) {
      await markDay(input, 'failed', 'no includable lesson text')
      return 0
    }
    const extracted = await extractObjectives(run, day, lessonFiles)
    tokens += extracted.tokens
    cutShort = extracted.cutShort
    plan = {
      lessonFiles,
      pool: extracted.pool,
      offered: 0,
      skippedObjectives: extracted.skipped,
      dropped: {},
    }
    input.plans.set(day, plan)
  }

  for (let round = 0; plan && round < input.rounds; round += 1) {
    const remaining = quota - (await activeCount())
    if (remaining <= 0 || plan.pool.length === 0) break
    if (outOfTime(run)) {
      cutShort = true
      break
    }
    const batch = plan.pool.splice(0, remaining * WEEKLY_QUIZ_OVER_ASK)
    tokens += await writeRound({ run, day, batch, keep: remaining, plan })
  }

  if ((await activeCount()) > 0) {
    await markDay(input, 'ready', undefined, plan)
    logGenerateEvent({ action: 'day', outcome: 'ready', week: event.week, day })
    return tokens
  }
  const failure = dayFailure(plan, cutShort)
  await markDay(input, 'failed', failure.error, plan)
  logGenerateEvent({ action: 'day', outcome: failure.outcome, week: event.week, day })
  return tokens
}

/** Why a day ended with no questions, and the name the log gives that outcome. */
function dayFailure(
  plan: DayPlan | undefined,
  cutShort: boolean,
): { error: string; outcome: string } {
  const dropped = Object.entries(plan?.dropped ?? {})
  const droppedCount = dropped.reduce((sum, [, count]) => sum + count, 0)
  if (droppedCount > 0) {
    const reasons = dropped.map(([reason, count]) => `${count} ${reason}`).join(', ')
    return {
      error: `no valid questions were generated; ${droppedCount} drafts failed validation (${reasons})`,
      outcome: `dropped-${droppedCount}`,
    }
  }
  if (cutShort) {
    return {
      error: 'generation ran out of time before this day was written',
      outcome: 'out-of-time',
    }
  }
  if (!plan?.offered) {
    return { error: 'no applied objectives were extracted', outcome: 'no-applied-objectives' }
  }
  return { error: 'no valid questions were generated', outcome: 'empty' }
}

/**
 * Objectives for a set of lesson files, lessons and labs first.
 * The model invents objectives for index pages, so one is kept only when its
 * evidence is in the chunk it was read from. The file name comes from the
 * chunk, never from the model.
 */
async function extractObjectives(
  run: Run,
  day: string,
  lessonFiles: readonly LessonFile[],
): Promise<{ pool: Objective[]; skipped: number; tokens: number; cutShort: boolean }> {
  let tokens = 0
  let skipped = 0
  const found: Objective[] = []
  for (const file of lessonFiles) {
    for (const chunk of chunkLesson(file.relativePath, file.text)) {
      // One model call per chunk. The chunks not reached in time are left unread.
      if (outOfTime(run)) return { pool: orderObjectives(found), skipped, tokens, cutShort: true }
      try {
        const reply = await askJson(
          run,
          extractObjectivesPrompt({
            week: run.event.week,
            day,
            lessonText: assembleDayLesson([{ relativePath: chunk.sourceFile, text: chunk.text }]),
          }),
        )
        tokens += reply.tokens
        for (const raw of listUnder(reply.parsed, 'objectives')) {
          const row = (raw ?? {}) as Record<string, unknown>
          const text = String(row.text ?? '').trim()
          if (!text) continue
          const evidence = String(row.evidence ?? '').trim()
          if (!quoteInText(evidence, chunk.text)) {
            skipped += 1
            continue
          }
          found.push({
            text,
            evidence,
            kind: String(row.kind ?? 'applied').trim() || 'applied',
            sourceFile: file.relativePath,
            lessonText: chunk.text,
          })
        }
      } catch (error) {
        tokens += tokensFromError(error)
        metricGenerationBedrockFailed()
        logGenerateError('extract', error)
      }
    }
  }
  return { pool: orderObjectives(found), skipped, tokens, cutShort: false }
}

/** The chunks behind a batch of objectives, each once, in batch order. */
function lessonParts(batch: readonly Objective[]): LessonFile[] {
  const parts: LessonFile[] = []
  const seen = new Set<string>()
  for (const objective of batch) {
    const key = `${objective.sourceFile}::${objective.lessonText}`
    if (seen.has(key)) continue
    seen.add(key)
    parts.push({ relativePath: objective.sourceFile, text: objective.lessonText })
  }
  return parts
}

/**
 * One write call for a batch of objectives, then the checks.
 * Code decides structure, source, and option shape. The model then solves the
 * survivors without the marked answer. Only drafts that pass both are saved,
 * at most `keep` of them.
 */
async function writeRound(input: {
  run: Run
  day: string
  batch: Objective[]
  keep: number
  plan: DayPlan
  onSaved?: (id: string) => void
}): Promise<number> {
  const { run, day, batch, plan } = input
  const { event } = run
  plan.offered += batch.length
  const parts = lessonParts(batch)
  let tokens = 0
  let rawDrafts: unknown[]
  try {
    const reply = await askJson(
      run,
      generationPrompt({
        week: event.week,
        day,
        count: batch.length,
        objectivesJson: JSON.stringify(
          batch.map((objective) => ({
            text: objective.text,
            evidence: objective.evidence,
            kind: objective.kind,
            sourceFile: objective.sourceFile,
          })),
        ),
        lessonText: assembleDayLesson(parts),
      }),
    )
    tokens += reply.tokens
    rawDrafts = listUnder(reply.parsed, 'questions').slice(0, batch.length)
  } catch (error) {
    tokens += tokensFromError(error)
    metricGenerationBedrockFailed()
    logGenerateError('generate', error)
    return tokens
  }

  const drop = (reason: string, draft: unknown) => {
    plan.dropped[reason] = (plan.dropped[reason] ?? 0) + 1
    logGenerateEvent({ action: 'validate', outcome: reason, week: event.week, day })
    run.onDrop?.({ day, reason, draft })
  }

  // A quote is checked against the whole file the writer was shown a part of.
  const shownFiles = new Map(
    parts.map((part) => [
      part.relativePath,
      plan.lessonFiles.find((file) => file.relativePath === part.relativePath)?.text ?? part.text,
    ]),
  )
  const candidates: Array<{ raw: unknown; question: DraftQuestion }> = []
  for (const raw of rawDrafts) {
    const checked = checkDraft(raw, day, shownFiles)
    if (checked.ok) candidates.push({ raw, question: checked.question })
    else drop(checked.reason, raw)
  }
  if (candidates.length === 0) return tokens

  if (outOfTime(run)) {
    // The check is a model call, and a draft that was not checked is never saved.
    for (const candidate of candidates) drop('answer check did not run', candidate.raw)
    return tokens
  }

  const questions = candidates.map((candidate) => candidate.question)
  let verdicts: ReturnType<typeof answerVerdicts>
  try {
    const cited = new Set(questions.map((question) => question.sourceFile))
    const reply = await askJson(
      run,
      answerCheckPrompt({
        questionsJson: JSON.stringify(blindQuestions(questions)),
        lessonText: assembleDayLesson(parts.filter((part) => cited.has(part.relativePath))),
      }),
      WEEKLY_QUIZ_CHECK_SYSTEM_PROMPT,
    )
    tokens += reply.tokens
    verdicts = answerVerdicts(questions, reply.parsed)
  } catch (error) {
    tokens += tokensFromError(error)
    metricGenerationBedrockFailed()
    logGenerateError('check', error)
    // A draft that was not checked is never saved.
    for (const candidate of candidates) drop('answer check did not run', candidate.raw)
    return tokens
  }

  let saved = 0
  for (const [index, candidate] of candidates.entries()) {
    const verdict = verdicts[index]
    if (!verdict.ok) {
      drop(verdict.reason, candidate.raw)
      continue
    }
    if (saved >= input.keep) continue
    const id = await saveQuestion(event, candidate.question)
    input.onSaved?.(id)
    saved += 1
  }
  return tokens
}

/** The rules code can decide alone: structure, stem material, source, and option shape. */
function checkDraft(
  raw: unknown,
  day: string,
  shownFiles: ReadonlyMap<string, string>,
): { ok: true; question: DraftQuestion } | { ok: false; reason: string } {
  const record = (raw ?? {}) as Record<string, unknown>
  const checked = validateDraftQuestion({
    ...record,
    sourceCommit: process.env.CURRICULUM_COMMIT ?? '',
    day,
  })
  if (!checked.ok) return checked
  if (refersToMissingMaterial(checked.question.prompt)) {
    return { ok: false, reason: 'stem refers to missing lesson material' }
  }
  const fileText = shownFiles.get(checked.question.sourceFile)
  if (fileText === undefined) return { ok: false, reason: 'source file is not in the lesson' }
  // What is saved is the file's own passage, not the model's copy of it.
  const sourceQuote = quoteSpan(String(record.sourceQuote ?? ''), fileText)
  if (!sourceQuote) return { ok: false, reason: 'source quote is not in the source file' }
  const shape = optionShapeProblem(checked.question.options, checked.question.correctOptionId)
  if (shape) return { ok: false, reason: shape }
  return { ok: true, question: { ...checked.question, sourceQuote } }
}

async function markDay(
  input: {
    jobDays: () => ReturnType<typeof dayStatuses>
    setDays: (rows: ReturnType<typeof dayStatuses>) => Promise<void>
    day: string
  },
  status: 'ready' | 'failed',
  error?: string,
  plan?: DayPlan,
): Promise<void> {
  const counts = plan
    ? {
        ...(Object.keys(plan.dropped).length > 0 ? { dropped: { ...plan.dropped } } : {}),
        ...(plan.skippedObjectives > 0 ? { skippedObjectives: plan.skippedObjectives } : {}),
      }
    : {}
  await input.setDays(
    input.jobDays().map((row) =>
      row.day === input.day ? { ...row, status, error, ...counts } : row,
    ),
  )
}

async function saveQuestion(event: GenerateEvent, question: DraftQuestion): Promise<string> {
  const now = new Date().toISOString()
  const row: WeeklyQuizQuestionRow = {
    id: newId('wq'),
    cohortId: event.cohortId,
    week: event.week,
    jobId: event.jobId,
    ...question,
    status: 'draft',
    createdAt: now,
    updatedAt: now,
  }
  await putQuestion(row)
  return row.id
}

/**
 * Replaces one draft. Only the replacement and the original can change, and
 * the original is swapped out only while it is still a draft.
 */
async function swapInReplacement(
  event: GenerateEvent,
  originalId: string,
  replacementId: string,
): Promise<void> {
  const replacement = await getQuestion(replacementId)
  if (!replacement || replacement.status !== 'draft') return
  const original = await getQuestion(originalId)
  const reject = async (row: WeeklyQuizQuestionRow, flag?: string) => {
    row.status = 'rejected'
    if (flag) row.flags = [...new Set([...row.flags, flag])]
    row.updatedAt = new Date().toISOString()
    await putQuestion(row)
  }
  if (!original || original.status !== 'draft') {
    await reject(replacement)
    return
  }
  // Every other question is weighed as fixed, and the replacement goes last.
  const others = (await listQuestions())
    .filter(
      (row) =>
        row.week === event.week &&
        row.id !== originalId &&
        row.id !== replacementId &&
        row.status !== 'rejected',
    )
    .map((row) => ({ ...row, status: 'approved' as const }))
  const weighed = [...others, replacement]
  const checks: Array<[string, string[]]> = [
    ['duplicate-stem', duplicateRejectIds(weighed)],
    ['recall-cap', recallRejectIds(weighed)],
    ['recall-surplus', surplusRecallRejectIds(weighed)],
  ]
  const failed = checks.find(([, ids]) => ids.includes(replacementId))
  if (failed) {
    await reject(replacement, failed[0])
    return
  }
  await reject(original)
}

async function regenerateOne(
  run: Run,
  included: IncludedFile[],
): Promise<{ tokens: number; replacementId?: string }> {
  const { event } = run
  const question = await getQuestion(event.regenerateQuestionId ?? '')
  if (!question) throw new Error('Question not found')
  if (question.status !== 'draft') return { tokens: 0 }
  const file = included.find((row) => row.relativePath === question.sourceFile)
  if (!file) throw new Error('Source lesson is missing')
  const text = stripSolutionSections(await readCurriculumObject(file.key))
  const lessonFiles = [{ relativePath: file.relativePath, text }]
  const extracted = await extractObjectives(run, question.day, lessonFiles)
  if (extracted.pool.length === 0 || outOfTime(run)) return { tokens: extracted.tokens }
  const plan: DayPlan = {
    lessonFiles,
    pool: extracted.pool,
    offered: 0,
    skippedObjectives: extracted.skipped,
    dropped: {},
  }
  let replacementId: string | undefined
  const tokens =
    extracted.tokens +
    (await writeRound({
      run,
      day: question.day,
      // One replacement is needed. Ask for a few so one can survive the checks.
      batch: plan.pool.splice(0, 2 * WEEKLY_QUIZ_OVER_ASK),
      keep: 1,
      plan,
      onSaved: (id) => {
        replacementId = id
      },
    }))
  return { tokens, replacementId }
}

/**
 * Reject duplicate and surplus-recall drafts across the week. No model calls.
 * Only drafts are rejected: a question staff approved stays approved.
 */
async function balanceWeek(event: GenerateEvent): Promise<void> {
  const weekQuestions = async () =>
    (await listQuestions()).filter((question) => question.week === event.week)
  const rejectDrafts = async (ids: readonly string[], flag: string) => {
    for (const id of ids) {
      const row = await getQuestion(id)
      // Read again, because staff may have reviewed the row since it was listed.
      if (!row || row.status !== 'draft') continue
      row.status = 'rejected'
      row.flags = [...new Set([...row.flags, flag])]
      row.updatedAt = new Date().toISOString()
      await putQuestion(row)
    }
  }

  await rejectDrafts(
    duplicateRejectIds(
      (await weekQuestions()).map((question) => ({
        id: question.id,
        prompt: question.prompt,
        day: question.day,
        flags: question.flags,
        status: question.status,
        options: question.options,
      })),
    ),
    'duplicate-stem',
  )
  await rejectDrafts(recallRejectIds(await weekQuestions()), 'recall-cap')
  await rejectDrafts(surplusRecallRejectIds(await weekQuestions()), 'recall-surplus')
}
