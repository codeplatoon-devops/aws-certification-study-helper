/**
 * Draw-time currency budget. A full exam stays fail-closed when validation
 * is on, but it may spend enough checks to fill 65 passing items.
 */
import { createHash } from 'node:crypto'
import { FULL_EXAM_QUESTIONS } from './domains.ts'

export const DRILL_CURRENCY_DEADLINE_MS = 12_000
export const FULL_EXAM_CURRENCY_DEADLINE_MS = 20_000
export const FULL_EXAM_VALIDATE_CAP = 80
/** Bedrock currency calls time out at 6s; keep 8s for the call plus writes. */
export const CURRENCY_CHECK_RESERVE_MS = 8_000
/** AppSync and the bank-review Lambda stop near 30s. */
export const DRAW_HARD_STOP_MS = 28_000
/** Leave this much Lambda time unused when the runtime reports its own limit. */
const LAMBDA_EXIT_MARGIN_MS = 2_000

export function currencyDrawPlan(input: {
  form: 'full' | 'drill'
  currencyValidate: boolean
  need: number
}): {
  allowUnchecked: boolean
  maxValidate: number
  deadlineMs: number
} {
  if (input.form === 'drill') {
    return {
      allowUnchecked: true,
      maxValidate: Math.max(0, input.need),
      deadlineMs: DRILL_CURRENCY_DEADLINE_MS,
    }
  }
  if (!input.currencyValidate) {
    return {
      allowUnchecked: true,
      maxValidate: 10,
      deadlineMs: DRILL_CURRENCY_DEADLINE_MS,
    }
  }
  return {
    allowUnchecked: false,
    maxValidate: FULL_EXAM_VALIDATE_CAP,
    deadlineMs: FULL_EXAM_CURRENCY_DEADLINE_MS,
  }
}

/** True when enough time remains to start one more currency call. */
export function currencyCheckHasReserve(
  now: number,
  stopAt: number,
  reserveMs = CURRENCY_CHECK_RESERVE_MS,
): boolean {
  return stopAt - now >= reserveMs
}

/**
 * When a draw may start currency checks. `stopAt` counts from the start of
 * the request, so time spent reading the bank shrinks the window.
 */
export function currencyCheckWindow(input: {
  startedAt: number
  now: number
  deadlineMs: number
  lambdaRemainingMs?: number
}): { deadline: number; stopAt: number } {
  let stopAt = input.startedAt + DRAW_HARD_STOP_MS
  if (Number.isFinite(input.lambdaRemainingMs)) {
    stopAt = Math.min(
      stopAt,
      input.now + Number(input.lambdaRemainingMs) - LAMBDA_EXIT_MARGIN_MS,
    )
  }
  return {
    deadline: Math.min(
      input.now + input.deadlineMs,
      stopAt - CURRENCY_CHECK_RESERVE_MS,
    ),
    stopAt,
  }
}

/** How many stale items to check in the next wave. */
export function currencyCheckBatchSize(input: {
  need: number
  picked: number
  checked: number
  maxValidate: number
  staleRemaining: number
  deadlinePassed: boolean
  remainingMs?: number
  reserveMs?: number
}): number {
  if (input.deadlinePassed) return 0
  if (
    typeof input.remainingMs === 'number' &&
    input.remainingMs < (input.reserveMs ?? CURRENCY_CHECK_RESERVE_MS)
  ) {
    return 0
  }
  if (input.picked >= input.need) return 0
  if (input.checked >= input.maxValidate) return 0
  if (input.staleRemaining <= 0) return 0
  return Math.min(
    input.maxValidate - input.checked,
    input.staleRemaining,
    Math.max(input.need - input.picked, 1),
  )
}

/** A short full exam is not a student draw: no questions and no token. */
export function studentDrawPayload<T>(input: {
  form: 'full' | 'drill'
  questions: T[]
}): { questions: T[]; complete: boolean } {
  if (input.form === 'full' && input.questions.length !== FULL_EXAM_QUESTIONS) {
    return { questions: [], complete: false }
  }
  return {
    questions: input.questions,
    complete: input.form === 'drill' ? input.questions.length > 0 : true,
  }
}

export function reportItemAllowed(
  tokenIds: readonly string[],
  itemId: string,
): boolean {
  const id = itemId.trim()
  return Boolean(id) && tokenIds.includes(id)
}

/** Stable attempt id so a grade retry does not write a second Attempt row. */
export function bankAttemptId(owner: string, drawToken: string): string {
  return createHash('sha256')
    .update(`bank-attempt:${owner}:${drawToken}`)
    .digest('hex')
}

/** Reporter identity stored on the shared BankItem. Not the raw Cognito sub. */
export function studentReporterHash(owner: string, itemId: string): string {
  return createHash('sha256')
    .update(`bank-report:${owner}:${itemId}`)
    .digest('hex')
}
