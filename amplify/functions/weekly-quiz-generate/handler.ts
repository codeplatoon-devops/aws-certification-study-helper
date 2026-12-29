import { runGenerationJob, type GenerateEvent } from './runJob.ts'
import { logGenerateError } from './observability.ts'

export const handler = async (event: GenerateEvent) => {
  try {
    if (!event?.jobId || !event.week || !event.cohortId) {
      throw new Error('jobId, week, and cohortId are required')
    }
    await runGenerationJob(event)
    return { ok: true }
  } catch (error) {
    logGenerateError('handler', error)
    throw error
  }
}
