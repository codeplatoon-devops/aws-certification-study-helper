import {
  WEEKLY_QUIZ_CANDIDATE_COUNT,
} from '../../../shared/weeklyQuiz/constants.ts'
import { classifyCurriculumPath, stripSolutionSections } from '../../../shared/weeklyQuiz/curriculumSelect.ts'
import { parseModelJson, validateDraftQuestion } from '../../../shared/weeklyQuiz/questionRules.ts'
import { newId } from '../shared/weeklyQuizStore/ids.ts'
import { dayStatuses, type WeeklyQuizQuestionRow } from '../shared/weeklyQuizStore/records.ts'
import {
  getJob,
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
import { generationPrompt } from './prompt.ts'

export type GenerateEvent = {
  jobId: string
  week: number
  cohortId: string
  retryDay?: string
}

type ModelFn = (prompt: string) => Promise<{ text: string; tokens: number }>

export async function runGenerationJob(
  event: GenerateEvent,
  model: ModelFn = converseText,
): Promise<void> {
  const started = Date.now()
  const job = await getJob(event.jobId)
  if (!job) throw new Error('job not found')
  job.status = 'running'
  job.updatedAt = new Date().toISOString()
  await putJob(job)

  const objects = await listCurriculumObjects(event.cohortId, event.week)
  const files = objects.map((object) => {
    const day = object.relativePath.includes('/')
      ? object.relativePath.split('/')[0]
      : 'root'
    return { ...object, ...classifyCurriculumPath(object.relativePath, day) }
  })
  const included = files.filter((file) => file.included)
  const days = [...new Set(included.map((file) => file.day))]
  if (event.retryDay && !days.includes(event.retryDay)) {
    days.push(event.retryDay)
  }
  const statuses = days.map((day) => ({ day, status: 'queued' as const }))
  job.daysJson = JSON.stringify(statuses)
  await putJob(job)

  let tokenUse = job.tokenUse ?? 0
  try {
    for (const day of days) {
      if (event.retryDay && day !== event.retryDay) continue
      const current = dayStatuses(job).map((row) =>
        row.day === day ? { ...row, status: 'running' as const } : row,
      )
      job.daysJson = JSON.stringify(current)
      await putJob(job)
      const dayFiles = included.filter((file) => file.day === day)
      for (const file of dayFiles) {
        const readySoFar = (await listQuestions()).filter(
          (question) => question.week === event.week && question.status !== 'rejected',
        ).length
        if (readySoFar >= WEEKLY_QUIZ_CANDIDATE_COUNT) break
        const lessonText = stripSolutionSections(await readCurriculumObject(file.key))
        if (!lessonText.trim()) continue
        let reply: { text: string; tokens: number }
        try {
          reply = await model(
            generationPrompt({
              week: event.week,
              day,
              sourceFile: file.relativePath,
              lessonText,
            }),
          )
        } catch (error) {
          metricGenerationBedrockFailed()
          logGenerateError('converse', error)
          continue
        }
        tokenUse += reply.tokens
        let parsed: { questions?: unknown[] }
        try {
          parsed = parseModelJson(reply.text) as { questions?: unknown[] }
        } catch (error) {
          logGenerateError('parse', error)
          continue
        }
        const existing = (await listQuestions()).filter(
          (question) =>
            question.week === event.week &&
            question.day === day &&
            question.sourceFile === file.relativePath &&
            question.status !== 'rejected',
        )
        if (existing.length > 0) {
          continue
        }
        for (const raw of parsed.questions ?? []) {
          const checked = validateDraftQuestion({
            ...(raw as object),
            sourceFile: file.relativePath,
            sourceCommit: process.env.CURRICULUM_COMMIT ?? '',
            day,
          })
          if (!checked.ok) continue
          const flags = checked.question.flags
          const now = new Date().toISOString()
          const row: WeeklyQuizQuestionRow = {
            id: newId('wq'),
            cohortId: event.cohortId,
            week: event.week,
            jobId: event.jobId,
            ...checked.question,
            flags,
            status: 'draft',
            createdAt: now,
            updatedAt: now,
          }
          await putQuestion(row)
        }
      }
      const readyAfterDay = (await listQuestions()).filter(
        (question) => question.week === event.week && question.status !== 'rejected',
      ).length
      const done = dayStatuses(job).map((row) =>
        row.day === day ? { ...row, status: 'ready' as const } : row,
      )
      job.daysJson = JSON.stringify(done)
      job.tokenUse = tokenUse
      job.updatedAt = new Date().toISOString()
      await putJob(job)
      logGenerateEvent({ action: 'day', outcome: 'ready', week: event.week, day })
      if (readyAfterDay >= WEEKLY_QUIZ_CANDIDATE_COUNT) break
    }

    const readyCount = (await listQuestions()).filter(
      (question) => question.week === event.week && question.status !== 'rejected',
    ).length
    job.status = readyCount > 0 ? 'ready' : 'failed'
    job.error = readyCount > 0 ? undefined : 'no valid questions were generated'
    if (readyCount < WEEKLY_QUIZ_CANDIDATE_COUNT) {
      logGenerateEvent({
        action: 'candidates',
        outcome: `only-${readyCount}`,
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
  metricGenerationLatency(Date.now() - started)
}
