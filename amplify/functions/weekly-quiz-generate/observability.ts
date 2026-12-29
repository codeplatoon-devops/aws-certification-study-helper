import { Logger } from '@aws-lambda-powertools/logger'
import { emitMetric } from '../shared/metrics.ts'

const logger = new Logger({ serviceName: 'weekly-quiz-generate' })

export function logGenerateEvent(fields: {
  action: string
  outcome: string
  week?: number
  day?: string
}): void {
  logger.info('weekly-quiz-generate', fields)
}

export function logGenerateError(action: string, error: unknown): void {
  logger.error('weekly-quiz-generate-error', {
    action,
    outcome: 'error',
    errorMessage: error instanceof Error ? error.message : 'unknown',
  })
}

export function metricGenerationJobFailed(): void {
  emitMetric('weekly-quiz-generate', 'GenerationJobFailed', 1)
}

export function metricGenerationBedrockFailed(): void {
  emitMetric('weekly-quiz-generate', 'GenerationBedrockFailed', 1)
}

export function metricGenerationLatency(ms: number): void {
  emitMetric('weekly-quiz-generate', 'WeeklyQuizGenerationLatencyMs', ms, 'Milliseconds')
}
