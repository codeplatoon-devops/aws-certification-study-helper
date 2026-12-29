import { Logger } from '@aws-lambda-powertools/logger'
import { emitMetric } from '../shared/metrics.ts'

const logger = new Logger({ serviceName: 'weekly-quiz' })

export function logWeeklyQuizEvent(fields: {
  action: string
  outcome: string
  week?: number
}): void {
  logger.info('weekly-quiz', fields)
}

export function logWeeklyQuizError(action: string, error: unknown): void {
  logger.error('weekly-quiz-error', {
    action,
    outcome: 'error',
    errorMessage: error instanceof Error ? error.message : 'unknown',
  })
}

export function metricWeeklyQuizAuthDenied(): void {
  emitMetric('weekly-quiz', 'WeeklyQuizAuthDenied', 1)
}

export function metricWeeklyQuizSubmitFailed(): void {
  emitMetric('weekly-quiz', 'WeeklyQuizSubmitFailed', 1)
}

export function metricWeeklyQuizError(): void {
  emitMetric('weekly-quiz', 'WeeklyQuizError', 1)
}

export function metricWeeklyQuizLatency(ms: number): void {
  emitMetric('weekly-quiz', 'WeeklyQuizLatencyMs', ms, 'Milliseconds')
}
