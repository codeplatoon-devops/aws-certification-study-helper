import type { BankIdentity } from '../../../shared/bankReview.ts'
import { normalizeBankIdentity } from '../../../shared/jeopardy/identityClaims.ts'
import {
  logWeeklyQuizError,
  logWeeklyQuizEvent,
  metricWeeklyQuizAuthDenied,
  metricWeeklyQuizError,
  metricWeeklyQuizLatency,
  metricWeeklyQuizSubmitFailed,
} from './observability.ts'
import {
  closeWeeklyQuiz,
  exportWeeklyQuizCsv,
  listWeeklyQuizQuestions,
  listWeeklyQuizWeeks,
  releaseWeeklyQuiz,
  reopenWeeklyQuiz,
  regenerateWeeklyQuizQuestion,
  reviewWeeklyQuizQuestion,
  saveWeeklyQuizAnswer,
  startWeeklyQuizAttempt,
  startWeeklyQuizGeneration,
  submitWeeklyQuizAttempt,
  voidWeeklyQuizQuestion,
  weeklyQuizCurriculumFiles,
  weeklyQuizGenerationStatus,
  weeklyQuizWeekStatus,
  weeklyQuizHistory,
  weeklyQuizHome,
  weeklyQuizStaffDashboard,
} from './service.ts'

type AppSyncEvent = {
  fieldName?: string
  info?: { fieldName?: string }
  arguments?: Record<string, unknown>
  identity?: BankIdentity | null
}

function fieldName(event: AppSyncEvent): string {
  return event.info?.fieldName ?? event.fieldName ?? ''
}

function requireString(args: Record<string, unknown>, key: string): string {
  const value = args[key]
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${key} is required`)
  return value.trim()
}

function requireInt(args: Record<string, unknown>, key: string): number {
  const value = args[key]
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(n)) throw new Error(`${key} must be an integer`)
  return n
}

export const handler = async (event: AppSyncEvent) => {
  const started = Date.now()
  const name = fieldName(event)
  const args = event.arguments ?? {}
  const identity = normalizeBankIdentity(event.identity as BankIdentity | null | undefined)
  try {
    const result = await dispatch(name, args, identity)
    logWeeklyQuizEvent({ action: name, outcome: 'ok', week: typeof args.week === 'number' ? args.week : undefined })
    return result
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown'
    if (message === 'FORBIDDEN' || message === 'NOT_ON_ROSTER') {
      metricWeeklyQuizAuthDenied()
    }
    const expected =
      /^(FORBIDDEN|NOT_ON_ROSTER|Sign in required|Weekly quizzes are hidden|.+ is required|.+ must be an integer|This quiz is not open\.|This attempt is already submitted\.|Start the quiz first\.|Unknown question|Unknown option|Approve exactly 12 questions before release\.|Every draft must be approved or rejected before release\.|Approve or reject the current drafts before generating again\.|Generation is already running for this week\.|Upload this week of curriculum before generating\.|That week has no quiz\.|Job not found|Question not found|Release not found|Unknown review action|Edit is not valid|That question is already rejected|Only a draft can be regenerated|Unsupported field:.+)$/.test(
        message,
      )
    if (!expected) {
      metricWeeklyQuizError()
      if (name === 'submitWeeklyQuizAttempt') metricWeeklyQuizSubmitFailed()
    }
    logWeeklyQuizError(name, error)
    throw error instanceof Error ? error : new Error('Weekly quiz request failed')
  } finally {
    metricWeeklyQuizLatency(Date.now() - started)
  }
}

async function dispatch(
  name: string,
  args: Record<string, unknown>,
  identity: BankIdentity | null | undefined,
) {
  switch (name) {
    case 'listWeeklyQuizWeeks':
      return listWeeklyQuizWeeks(identity)
    case 'weeklyQuizCurriculumFiles':
      return weeklyQuizCurriculumFiles(identity, requireInt(args, 'week'))
    case 'weeklyQuizWeekStatus':
      return weeklyQuizWeekStatus(identity, requireInt(args, 'week'))
    case 'startWeeklyQuizGeneration':
      return startWeeklyQuizGeneration(
        identity,
        requireInt(args, 'week'),
        typeof args.retryDay === 'string' ? args.retryDay : undefined,
      )
    case 'weeklyQuizGenerationStatus':
      return weeklyQuizGenerationStatus(identity, requireString(args, 'jobId'))
    case 'listWeeklyQuizQuestions':
      return listWeeklyQuizQuestions(identity, requireInt(args, 'week'))
    case 'reviewWeeklyQuizQuestion':
      return reviewWeeklyQuizQuestion(
        identity,
        requireString(args, 'questionId'),
        requireString(args, 'action'),
        typeof args.editsJson === 'string' ? args.editsJson : undefined,
      )
    case 'regenerateWeeklyQuizQuestion':
      return regenerateWeeklyQuizQuestion(identity, requireString(args, 'questionId'))
    case 'releaseWeeklyQuiz':
      return releaseWeeklyQuiz(identity, requireInt(args, 'week'))
    case 'closeWeeklyQuiz':
      return closeWeeklyQuiz(identity, requireString(args, 'releaseId'))
    case 'reopenWeeklyQuiz':
      return reopenWeeklyQuiz(identity, requireString(args, 'releaseId'))
    case 'voidWeeklyQuizQuestion':
      return voidWeeklyQuizQuestion(
        identity,
        requireString(args, 'releaseId'),
        requireString(args, 'questionId'),
      )
    case 'weeklyQuizStaffDashboard':
      return weeklyQuizStaffDashboard(
        identity,
        args.week == null ? undefined : requireInt(args, 'week'),
      )
    case 'exportWeeklyQuizCsv':
      return exportWeeklyQuizCsv(
        identity,
        args.week == null ? undefined : requireInt(args, 'week'),
      )
    case 'weeklyQuizHome':
      return weeklyQuizHome(identity)
    case 'startWeeklyQuizAttempt':
      return startWeeklyQuizAttempt(identity, requireString(args, 'releaseId'))
    case 'saveWeeklyQuizAnswer':
      return saveWeeklyQuizAnswer(
        identity,
        requireString(args, 'releaseId'),
        requireString(args, 'questionId'),
        requireString(args, 'optionId'),
      )
    case 'submitWeeklyQuizAttempt':
      return submitWeeklyQuizAttempt(identity, requireString(args, 'releaseId'))
    case 'weeklyQuizHistory':
      return weeklyQuizHistory(identity)
    default:
      throw new Error(`Unsupported field: ${name || 'unknown'}`)
  }
}
