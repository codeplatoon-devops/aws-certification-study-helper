import type { BankIdentity } from '../../../shared/bankReview.ts'
import {
  FOXTROT_COHORT_ID,
  WEEKLY_QUIZ_QUESTION_COUNT,
  isFoxtrotQuizWeek,
  resultTtlEpoch,
  weeklyQuizEnabled,
} from '../../../shared/weeklyQuiz/constants.ts'
import {
  studentMayTakeQuiz,
  weeklyQuizStudentSub,
  weeklyQuizUsername,
} from '../../../shared/weeklyQuiz/access.ts'
import { weeklyQuizStaffAllowed } from './staffAccess.ts'
import { classifyCurriculumPath, emptyDayNotice } from '../../../shared/weeklyQuiz/curriculumSelect.ts'
import {
  looksLikeSimpleRecall,
  validateDraftQuestion,
} from '../../../shared/weeklyQuiz/questionRules.ts'
import { scoreReleasedQuiz } from '../../../shared/weeklyQuiz/grading.ts'
import {
  aggregateScore,
  missedQuizCount,
  weeklyClassAverage,
  weeklyScore,
} from '../../../shared/weeklyQuiz/progress.ts'
import { seededShuffle } from '../../../shared/weeklyQuiz/shuffle.ts'
import { FOXTROT_QUIZ_WEEKS, WEEKLY_QUIZ_WEEK_TOPICS } from '../../../shared/weeklyQuiz/constants.ts'
import type { FrozenQuizQuestion } from '../../../shared/weeklyQuiz/types.ts'
import { attemptId, memberId, newId, weekId } from '../shared/weeklyQuizStore/ids.ts'
import {
  frozenQuestions,
  parseJson,
  type WeeklyQuizAttemptRow,
  type WeeklyQuizJobRow,
  type WeeklyQuizQuestionRow,
} from '../shared/weeklyQuizStore/records.ts'
import {
  getAttempt,
  getJob,
  getMember,
  getQuestion,
  getRelease,
  getWeek,
  listAttempts,
  listCurriculumObjects,
  listMembers,
  listQuestions,
  listReleases,
  putAttempt,
  putJob,
  putQuestion,
  putRelease,
  putWeek,
} from '../shared/weeklyQuizStore/store.ts'

function requireEnabled(): void {
  if (!weeklyQuizEnabled()) throw new Error('Weekly quizzes are hidden.')
}

/** The generate Lambda is stopped at 15 minutes. A run that was cut off never reports back. */
const GENERATION_STALE_MS = 16 * 60 * 1000

/** Fails a queued or running job that has not been heard from for too long. */
async function failIfStale(job: WeeklyQuizJobRow): Promise<void> {
  const inProgress = job.status === 'queued' || job.status === 'running'
  const quietMs = Date.now() - Date.parse(job.updatedAt)
  if (inProgress && quietMs > GENERATION_STALE_MS) {
    job.status = 'failed'
    job.error = 'Generation timed out.'
    job.updatedAt = new Date().toISOString()
    await putJob(job)
  }
}

/** One run at a time for a week. A run that was cut off does not count. */
async function requireNoRunInProgress(week: number): Promise<void> {
  const latest = await latestJobForWeek(week)
  if (!latest) return
  await failIfStale(latest)
  if (latest.status === 'queued' || latest.status === 'running') {
    throw new Error('Generation is already running for this week.')
  }
}

async function requireStaff(identity: BankIdentity | null | undefined): Promise<string> {
  if (!(await weeklyQuizStaffAllowed(identity))) throw new Error('FORBIDDEN')
  return identity?.sub?.trim() || 'staff'
}

function requireStudent(identity: BankIdentity | null | undefined): string {
  const sub = weeklyQuizStudentSub(identity)
  if (!sub) throw new Error('Sign in required')
  return sub
}

async function requireActiveMember(identity: BankIdentity | null | undefined) {
  const username = weeklyQuizUsername(identity)
  const member = username
    ? await getMember(memberId(FOXTROT_COHORT_ID, username))
    : undefined
  if (!member || !studentMayTakeQuiz(member.status)) throw new Error('NOT_ON_ROSTER')
  const sub = weeklyQuizStudentSub(identity)
  if (sub && member.studentSub !== sub) {
    member.studentSub = sub
    const { putMember } = await import('../shared/weeklyQuizStore/store.ts')
    await putMember(member)
  }
  return member
}

export async function listWeeklyQuizWeeks(identity: BankIdentity | null | undefined) {
  requireEnabled()
  await requireStaff(identity)
  return FOXTROT_QUIZ_WEEKS.map((week) => ({
    week,
    topic: WEEKLY_QUIZ_WEEK_TOPICS[week],
  }))
}

export async function weeklyQuizWeekStatus(
  identity: BankIdentity | null | undefined,
  week: number,
) {
  requireEnabled()
  await requireStaff(identity)
  if (!isFoxtrotQuizWeek(week)) throw new Error('That week has no quiz.')
  const questions = (await listQuestions()).filter((question) => question.week === week)
  const release = (await listReleases())
    .filter((row) => row.cohortId === FOXTROT_COHORT_ID && row.week === week)
    .sort((a, b) => b.releasedAt.localeCompare(a.releasedAt))[0]
  return {
    week,
    approved: questions.filter((question) => question.status === 'approved').length,
    drafts: questions.filter((question) => question.status === 'draft').length,
    releaseId: release?.id ?? null,
    status: release?.status ?? 'none',
    voidedIds: release ? parseJson<string[]>(release.voidedIdsJson, []) : [],
    frozen: release
      ? frozenQuestions(release).map((question) => ({
          id: question.id,
          prompt: question.prompt,
        }))
      : [],
  }
}

export async function weeklyQuizCurriculumFiles(
  identity: BankIdentity | null | undefined,
  week: number,
) {
  requireEnabled()
  await requireStaff(identity)
  if (!isFoxtrotQuizWeek(week)) throw new Error('That week has no quiz.')
  const objects = await listCurriculumObjects(FOXTROT_COHORT_ID, week)
  const files = objects.map((object) => {
    const day = object.relativePath.includes('/')
      ? object.relativePath.split('/')[0]
      : 'root'
    return classifyCurriculumPath(object.relativePath, day)
  })
  const days = [...new Set(files.map((file) => file.day))]
  const notices = days
    .map((day) => emptyDayNotice(day, files))
    .filter((notice): notice is string => Boolean(notice))
  await putWeek({
    id: weekId(FOXTROT_COHORT_ID, week),
    cohortId: FOXTROT_COHORT_ID,
    week,
    sourceCommit: process.env.CURRICULUM_COMMIT ?? '',
    filesJson: JSON.stringify(files.filter((file) => file.included)),
    skippedJson: JSON.stringify(files.filter((file) => !file.included)),
    updatedAt: new Date().toISOString(),
  })
  return { week, files, notices }
}

export async function startWeeklyQuizGeneration(
  identity: BankIdentity | null | undefined,
  week: number,
  retryDay?: string,
) {
  requireEnabled()
  await requireStaff(identity)
  if (!isFoxtrotQuizWeek(week)) throw new Error('That week has no quiz.')
  const objects = await listCurriculumObjects(FOXTROT_COHORT_ID, week)
  if (objects.length === 0) throw new Error('Upload this week of curriculum before generating.')
  const leftoverDrafts = (await listQuestions()).filter(
    (question) => question.week === week && question.status === 'draft',
  )
  if (!retryDay && leftoverDrafts.length > 0) {
    throw new Error('Approve or reject the current drafts before generating again.')
  }
  await requireNoRunInProgress(week)
  const now = new Date().toISOString()
  const job = {
    id: newId('job'),
    cohortId: FOXTROT_COHORT_ID,
    week,
    status: 'queued' as const,
    daysJson: '[]',
    tokenUse: 0,
    createdAt: now,
    updatedAt: now,
  }
  await putJob(job)
  const generateName = process.env.GENERATE_FUNCTION_NAME?.trim()
  if (generateName) {
    const { LambdaClient, InvokeCommand } = await import('@aws-sdk/client-lambda')
    const lambda = new LambdaClient({})
    await lambda.send(
      new InvokeCommand({
        FunctionName: generateName,
        InvocationType: 'Event',
        Payload: Buffer.from(
          JSON.stringify({
            jobId: job.id,
            week,
            cohortId: FOXTROT_COHORT_ID,
            retryDay,
          }),
        ),
      }),
    )
  } else if (process.env.WEEKLY_QUIZ_STORE === 'memory') {
    const { runGenerationJob } = await import('../weekly-quiz-generate/runJob.ts')
    const { memoryGenerateModel } = await import('../weekly-quiz-generate/memoryModel.ts')
    await runGenerationJob(
      { jobId: job.id, week, cohortId: FOXTROT_COHORT_ID, retryDay },
      memoryGenerateModel,
    )
  }
  return (await getJob(job.id)) ?? job
}

export async function weeklyQuizGenerationStatus(
  identity: BankIdentity | null | undefined,
  jobId: string,
) {
  requireEnabled()
  await requireStaff(identity)
  const job = await getJob(jobId)
  if (!job) throw new Error('Job not found')
  await failIfStale(job)
  return job
}

export async function listWeeklyQuizQuestions(
  identity: BankIdentity | null | undefined,
  week: number,
) {
  requireEnabled()
  await requireStaff(identity)
  return (await listQuestions()).filter((question) => question.week === week)
}

export async function reviewWeeklyQuizQuestion(
  identity: BankIdentity | null | undefined,
  questionId: string,
  action: string,
  editsJson?: string,
) {
  requireEnabled()
  const reviewerSub = await requireStaff(identity)
  const question = await getQuestion(questionId)
  if (!question) throw new Error('Question not found')
  if (editsJson) {
    const edits = parseJson<Partial<WeeklyQuizQuestionRow>>(editsJson, {})
    const keyed = (row: Pick<WeeklyQuizQuestionRow, 'options' | 'correctOptionId'>) =>
      row.options.find((option) => option.id === row.correctOptionId)?.text
    const promptBefore = question.prompt
    const keyBefore = keyed(question)
    // A recall flag the wording rules did not raise came from the model's `kind`.
    const modelRecall =
      question.flags.includes('simple-recall') && !looksLikeSimpleRecall(promptBefore)
    if (edits.prompt) question.prompt = edits.prompt
    if (edits.options) question.options = edits.options
    if (edits.correctOptionId) question.correctOptionId = edits.correctOptionId
    if (edits.explanations) question.explanations = edits.explanations
    const checked = validateDraftQuestion({
      ...question,
      kind: modelRecall ? 'recall' : undefined,
    })
    if (!checked.ok) throw new Error('Edit is not valid')
    const flags = [
      ...new Set([
        ...checked.question.flags,
        ...question.flags.filter(
          (flag) => flag === 'unsupported-key' || flag === 'quote-unverified',
        ),
      ]),
    ]
    if (question.sourceQuote) {
      if (keyed(checked.question) !== keyBefore) {
        // The quote supported the old answer.
        delete question.sourceQuote
        if (flags.includes('quote-unverified')) flags.splice(flags.indexOf('quote-unverified'), 1)
      } else if (checked.question.prompt !== promptBefore && !flags.includes('quote-unverified')) {
        flags.push('quote-unverified')
      }
    }
    question.prompt = checked.question.prompt
    question.options = checked.question.options
    question.correctOptionId = checked.question.correctOptionId
    question.explanations = checked.question.explanations
    question.flags = flags
  }
  if (action === 'approve') {
    const approvedCount = (await listQuestions()).filter(
      (row) => row.week === question.week && row.status === 'approved' && row.id !== question.id,
    ).length
    if (approvedCount >= WEEKLY_QUIZ_QUESTION_COUNT) {
      throw new Error('Approve exactly 12 questions before release.')
    }
    question.status = 'approved'
  }
  else if (action === 'reject') question.status = 'rejected'
  else if (action !== 'edit') throw new Error('Unknown review action')
  question.reviewerSub = reviewerSub
  question.updatedAt = new Date().toISOString()
  await putQuestion(question)
  return question
}

export async function regenerateWeeklyQuizQuestion(
  identity: BankIdentity | null | undefined,
  questionId: string,
) {
  requireEnabled()
  await requireStaff(identity)
  const question = await getQuestion(questionId)
  if (!question) throw new Error('Question not found')
  if (question.status === 'rejected') throw new Error('That question is already rejected')
  if (question.status !== 'draft') throw new Error('Only a draft can be regenerated')
  await requireNoRunInProgress(question.week)
  const now = new Date().toISOString()
  const job = {
    id: newId('job'),
    cohortId: FOXTROT_COHORT_ID,
    week: question.week,
    status: 'queued' as const,
    daysJson: '[]',
    tokenUse: 0,
    createdAt: now,
    updatedAt: now,
  }
  await putJob(job)
  const generateName = process.env.GENERATE_FUNCTION_NAME?.trim()
  const payload = {
    jobId: job.id,
    week: question.week,
    cohortId: FOXTROT_COHORT_ID,
    regenerateQuestionId: question.id,
  }
  if (generateName) {
    const { LambdaClient, InvokeCommand } = await import('@aws-sdk/client-lambda')
    const lambda = new LambdaClient({})
    await lambda.send(
      new InvokeCommand({
        FunctionName: generateName,
        InvocationType: 'Event',
        Payload: Buffer.from(JSON.stringify(payload)),
      }),
    )
  } else if (process.env.WEEKLY_QUIZ_STORE === 'memory') {
    const { runGenerationJob } = await import('../weekly-quiz-generate/runJob.ts')
    const { memoryGenerateModel } = await import('../weekly-quiz-generate/memoryModel.ts')
    await runGenerationJob(payload, memoryGenerateModel)
  }
  return (await getJob(job.id)) ?? job
}

export async function releaseWeeklyQuiz(
  identity: BankIdentity | null | undefined,
  week: number,
) {
  requireEnabled()
  await requireStaff(identity)
  const approved = (await listQuestions()).filter(
    (question) => question.week === week && question.status === 'approved',
  )
  if (approved.length !== WEEKLY_QUIZ_QUESTION_COUNT) {
    throw new Error('Approve exactly 12 questions before release.')
  }
  if (
    (await listQuestions()).some(
      (question) => question.week === week && question.status === 'draft',
    )
  ) {
    throw new Error('Every draft must be approved or rejected before release.')
  }
  const chosen = approved
  const frozen: FrozenQuizQuestion[] = chosen.map((question) => ({
    id: question.id,
    prompt: question.prompt,
    options: question.options,
    correctOptionId: question.correctOptionId,
    explanations: question.explanations,
    sourceFile: question.sourceFile,
    // Students see the quote as support for the answer, so an unchecked one stays out.
    sourceQuote: question.flags?.includes('quote-unverified') ? undefined : question.sourceQuote,
    day: question.day,
    topic: question.topic,
  }))
  const release = {
    id: newId('rel'),
    cohortId: FOXTROT_COHORT_ID,
    week,
    status: 'open' as const,
    frozenJson: JSON.stringify(frozen),
    voidedIdsJson: '[]',
    releasedAt: new Date().toISOString(),
  }
  const openReleases = (await listReleases()).filter(
    (row) => row.cohortId === FOXTROT_COHORT_ID && row.status === 'open',
  )
  for (const previous of openReleases) {
    previous.status = 'closed'
    previous.closedAt = new Date().toISOString()
    await putRelease(previous)
  }
  await putRelease(release)
  return { id: release.id, week, status: release.status, questionCount: frozen.length }
}

export async function closeWeeklyQuiz(
  identity: BankIdentity | null | undefined,
  releaseId: string,
) {
  requireEnabled()
  await requireStaff(identity)
  const release = await getRelease(releaseId)
  if (!release) throw new Error('Release not found')
  release.status = 'closed'
  release.closedAt = new Date().toISOString()
  await putRelease(release)
  return release
}

export async function reopenWeeklyQuiz(
  identity: BankIdentity | null | undefined,
  releaseId: string,
) {
  requireEnabled()
  await requireStaff(identity)
  const release = await getRelease(releaseId)
  if (!release) throw new Error('Release not found')
  const openReleases = (await listReleases()).filter(
    (row) => row.cohortId === FOXTROT_COHORT_ID && row.status === 'open' && row.id !== release.id,
  )
  for (const previous of openReleases) {
    previous.status = 'closed'
    previous.closedAt = new Date().toISOString()
    await putRelease(previous)
  }
  release.status = 'open'
  release.closedAt = undefined
  await putRelease(release)
  return release
}

export async function voidWeeklyQuizQuestion(
  identity: BankIdentity | null | undefined,
  releaseId: string,
  questionId: string,
) {
  requireEnabled()
  await requireStaff(identity)
  const release = await getRelease(releaseId)
  if (!release) throw new Error('Release not found')
  const frozenIds = new Set(frozenQuestions(release).map((question) => question.id))
  if (!frozenIds.has(questionId)) throw new Error('Unknown question')
  const voided = new Set(parseJson<string[]>(release.voidedIdsJson, []))
  voided.add(questionId)
  release.voidedIdsJson = JSON.stringify([...voided])
  await putRelease(release)
  const attempts = (await listAttempts()).filter((attempt) => attempt.releaseId === releaseId)
  const questions = frozenQuestions(release)
  for (const attempt of attempts) {
    if (!attempt.submitted) continue
    const answers = parseJson<Record<string, string>>(attempt.answersJson, {})
    const score = scoreReleasedQuiz(questions, answers, voided)
    attempt.correct = score.correct
    attempt.total = score.total
    attempt.updatedAt = new Date().toISOString()
    await putAttempt(attempt)
  }
  return { releaseId, voidedIds: [...voided] }
}

function openReleaseForStudent(releases: Awaited<ReturnType<typeof listReleases>>) {
  return releases
    .filter((release) => release.cohortId === FOXTROT_COHORT_ID && release.status === 'open')
    .sort((a, b) => b.releasedAt.localeCompare(a.releasedAt))[0]
}

export async function weeklyQuizHome(identity: BankIdentity | null | undefined) {
  requireEnabled()
  const sub = requireStudent(identity)
  if (await weeklyQuizStaffAllowed(identity)) {
    return { role: 'staff', open: null }
  }
  await requireActiveMember(identity)
  const open = openReleaseForStudent(await listReleases())
  if (!open) return { role: 'student', open: null }
  const attempt = await getAttempt(attemptId(open.id, sub))
  return {
    role: 'student',
    open: {
      releaseId: open.id,
      week: open.week,
      topic: WEEKLY_QUIZ_WEEK_TOPICS[open.week],
      submitted: Boolean(attempt?.submitted),
    },
  }
}

function studentQuestions(
  frozen: FrozenQuizQuestion[],
  order: string[],
  optionOrder: Record<string, string[]>,
  includeAnswers: boolean,
) {
  return order.map((id) => {
    const question = frozen.find((row) => row.id === id)
    if (!question) throw new Error('Question missing from release')
    const options = (optionOrder[id] ?? question.options.map((option) => option.id))
      .map((optionId) => question.options.find((option) => option.id === optionId))
      .filter((option): option is NonNullable<typeof option> => Boolean(option))
    const view = { id: question.id, prompt: question.prompt, options, day: question.day, topic: question.topic, sourceFile: question.sourceFile }
    // The quote shows why the answer is right, so it waits for the answers.
    return includeAnswers
      ? {
          ...view,
          correctOptionId: question.correctOptionId,
          explanations: question.explanations,
          sourceQuote: question.sourceQuote,
        }
      : view
  })
}

export async function startWeeklyQuizAttempt(
  identity: BankIdentity | null | undefined,
  releaseId: string,
) {
  requireEnabled()
  const sub = requireStudent(identity)
  await requireActiveMember(identity)
  const release = await getRelease(releaseId)
  if (!release) throw new Error('This quiz is not open.')
  const id = attemptId(releaseId, sub)
  let attempt = await getAttempt(id)
  const currentOpen = openReleaseForStudent(await listReleases())
  if (release.status !== 'open' || currentOpen?.id !== release.id) {
    if (attempt?.submitted) {
      return attemptView(attempt, frozenQuestions(release), true)
    }
    throw new Error('This quiz is not open.')
  }
  const frozen = frozenQuestions(release)
  if (!attempt) {
    const order = seededShuffle(
      frozen.map((question) => question.id),
      `${sub}:${releaseId}`,
    )
    const optionOrder: Record<string, string[]> = {}
    for (const question of frozen) {
      optionOrder[question.id] = seededShuffle(
        question.options.map((option) => option.id),
        `${sub}:${releaseId}:${question.id}`,
      )
    }
    attempt = {
      id,
      cohortId: FOXTROT_COHORT_ID,
      releaseId,
      week: release.week,
      studentSub: sub,
      orderJson: JSON.stringify({ order, optionOrder }),
      answersJson: '{}',
      correct: 0,
      total: frozen.length,
      submitted: false,
      ttl: resultTtlEpoch(),
      updatedAt: new Date().toISOString(),
    }
    await putAttempt(attempt)
  }
  return attemptView(attempt, frozen, attempt.submitted)
}

export async function saveWeeklyQuizAnswer(
  identity: BankIdentity | null | undefined,
  releaseId: string,
  questionId: string,
  optionId: string,
) {
  requireEnabled()
  const sub = requireStudent(identity)
  await requireActiveMember(identity)
  const release = await getRelease(releaseId)
  const currentOpen = openReleaseForStudent(await listReleases())
  if (!release || release.status !== 'open' || currentOpen?.id !== release.id) {
    throw new Error('This quiz is not open.')
  }
  const attempt = await getAttempt(attemptId(releaseId, sub))
  if (!attempt) throw new Error('Start the quiz first.')
  if (attempt.submitted) throw new Error('This attempt is already submitted.')
  const frozen = frozenQuestions(release)
  const question = frozen.find((row) => row.id === questionId)
  if (!question) throw new Error('Unknown question')
  if (!question.options.some((option) => option.id === optionId)) {
    throw new Error('Unknown option')
  }
  const answers = parseJson<Record<string, string>>(attempt.answersJson, {})
  answers[questionId] = optionId
  attempt.answersJson = JSON.stringify(answers)
  attempt.updatedAt = new Date().toISOString()
  await putAttempt(attempt)
  return { saved: true, questionId }
}

export async function submitWeeklyQuizAttempt(
  identity: BankIdentity | null | undefined,
  releaseId: string,
) {
  requireEnabled()
  const sub = requireStudent(identity)
  await requireActiveMember(identity)
  const release = await getRelease(releaseId)
  if (!release) throw new Error('Release not found')
  const attempt = await getAttempt(attemptId(releaseId, sub))
  if (!attempt) throw new Error('Start the quiz first.')
  if (attempt.submitted) {
    return attemptView(attempt, frozenQuestions(release), true)
  }
  const currentOpen = openReleaseForStudent(await listReleases())
  if (release.status !== 'open' || currentOpen?.id !== release.id) {
    throw new Error('This quiz is not open.')
  }
  const frozen = frozenQuestions(release)
  const voided = new Set(parseJson<string[]>(release.voidedIdsJson, []))
  const answers = parseJson<Record<string, string>>(attempt.answersJson, {})
  const score = scoreReleasedQuiz(frozen, answers, voided)
  attempt.correct = score.correct
  attempt.total = score.total
  attempt.submitted = true
  attempt.submittedAt = new Date().toISOString()
  attempt.updatedAt = attempt.submittedAt
  await putAttempt(attempt)
  return attemptView(attempt, frozen, true)
}

function attemptView(
  attempt: WeeklyQuizAttemptRow,
  frozen: FrozenQuizQuestion[],
  includeAnswers: boolean,
) {
  const orderState = parseJson<{ order: string[]; optionOrder: Record<string, string[]> }>(
    attempt.orderJson,
    { order: frozen.map((question) => question.id), optionOrder: {} },
  )
  const answers = parseJson<Record<string, string>>(attempt.answersJson, {})
  return {
    releaseId: attempt.releaseId,
    week: attempt.week,
    submitted: attempt.submitted,
    answers,
    correct: includeAnswers ? attempt.correct : undefined,
    total: includeAnswers ? attempt.total : undefined,
    percent: includeAnswers ? weeklyScore(attempt.correct, attempt.total) : undefined,
    questions: studentQuestions(frozen, orderState.order, orderState.optionOrder, includeAnswers),
  }
}

export async function weeklyQuizHistory(identity: BankIdentity | null | undefined) {
  requireEnabled()
  const sub = requireStudent(identity)
  if (!(await weeklyQuizStaffAllowed(identity))) await requireActiveMember(identity)
  const mine = (await listAttempts()).filter(
    (attempt) => attempt.studentSub === sub && attempt.submitted,
  )
  const aggregate = aggregateScore(
    mine.map((attempt) => ({
      studentSub: attempt.studentSub,
      week: attempt.week,
      correct: attempt.correct,
      total: attempt.total,
      submitted: attempt.submitted,
    })),
  )
  return {
    weeks: mine.map((attempt) => ({
      week: attempt.week,
      releaseId: attempt.releaseId,
      correct: attempt.correct,
      total: attempt.total,
      percent: weeklyScore(attempt.correct, attempt.total),
    })),
    aggregate,
  }
}

export async function weeklyQuizStaffDashboard(
  identity: BankIdentity | null | undefined,
  week?: number,
) {
  requireEnabled()
  await requireStaff(identity)
  const members = (await listMembers()).filter((member) => member.status === 'active')
  const releases = (await listReleases()).filter((release) =>
    week ? release.week === week : true,
  )
  const attempts = await listAttempts()
  const weeks = (week ? [week] : [...FOXTROT_QUIZ_WEEKS]).map((quizWeek) => {
    const release = releases
      .filter((row) => row.week === quizWeek)
      .sort((a, b) => b.releasedAt.localeCompare(a.releasedAt))[0]
    const rows = members.map((member) => {
      const attempt = release
        ? attempts.find(
            (row) =>
              row.releaseId === release.id &&
              row.submitted &&
              (row.studentSub === member.studentSub || row.studentSub === member.username),
          )
        : undefined
      return {
        username: member.username,
        submitted: Boolean(attempt),
        correct: attempt?.correct ?? 0,
        total: attempt?.total ?? 0,
        percent: attempt ? weeklyScore(attempt.correct, attempt.total) : null,
      }
    })
    const submitted = rows.filter((row) => row.submitted)
    return {
      week: quizWeek,
      topic: WEEKLY_QUIZ_WEEK_TOPICS[quizWeek],
      released: Boolean(release),
      status: release?.status ?? 'none',
      submitted: submitted.length,
      missed: release ? rows.length - submitted.length : 0,
      classAverage: weeklyClassAverage(
        rows.map((row) => ({
          studentSub: row.username,
          correct: row.correct,
          total: row.total,
          percent: row.percent ?? 0,
          submitted: row.submitted,
        })),
      ),
      students: rows,
    }
  })
  const aggregate = members.map((member) => {
    const mine = attempts.filter(
      (attempt) =>
        attempt.submitted &&
        (attempt.studentSub === member.studentSub || attempt.studentSub === member.username),
    )
    const score = aggregateScore(
      mine.map((attempt) => ({
        studentSub: attempt.studentSub,
        week: attempt.week,
        correct: attempt.correct,
        total: attempt.total,
        submitted: true,
      })),
    )
    return {
      username: member.username,
      ...score,
      missed: missedQuizCount(
        [...new Set(releases.map((release) => release.week))],
        mine.map((attempt) => attempt.week),
      ),
    }
  })
  return { weeks, aggregate }
}

function csvCell(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replaceAll('"', '""')}"`
  return value
}

export async function exportWeeklyQuizCsv(
  identity: BankIdentity | null | undefined,
  week?: number,
) {
  const dashboard = await weeklyQuizStaffDashboard(identity, week)
  const lines = ['week,username,submitted,correct,total,percent']
  for (const weekRow of dashboard.weeks) {
    for (const student of weekRow.students) {
      lines.push(
        [
          weekRow.week,
          csvCell(student.username),
          student.submitted ? 'yes' : 'no',
          student.correct,
          student.total,
          student.percent ?? '',
        ].join(','),
      )
    }
  }
  return { csv: lines.join('\n') }
}

export async function latestJobForWeek(week: number) {
  const { listJobs } = await import('../shared/weeklyQuizStore/store.ts')
  return (await listJobs())
    .filter((job) => job.week === week)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
}

export { getWeek }
