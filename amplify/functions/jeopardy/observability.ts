import { Logger } from '@aws-lambda-powertools/logger'
import { emitMetric } from '../shared/metrics.ts'

const logger = new Logger({ serviceName: 'jeopardy' })

export type JeopardyLogFields = {
  action: string
  outcome: string
  sessionId?: string
  roundNumber?: number
}

/** Structured logs only — never answers, keys, or display names. */
export function logJeopardyEvent(fields: JeopardyLogFields): void {
  logger.info('jeopardy', fields)
}

export function metricAuthDenied(): void {
  emitMetric('jeopardy', 'AuthDenied', 1)
}

export function metricJoinFailed(): void {
  emitMetric('jeopardy', 'JoinFailed', 1)
}

export function metricJoinRateLimited(): void {
  emitMetric('jeopardy', 'JoinRateLimited', 1)
}

export function metricMidGameVoid(): void {
  emitMetric('jeopardy', 'MidGameVoid', 1)
}