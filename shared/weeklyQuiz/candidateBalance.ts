import {
  WEEKLY_QUIZ_MIN_READY_COUNT,
  WEEKLY_QUIZ_RECALL_MAX_RATIO,
} from './constants.ts'

export type BalanceQuestion = {
  id: string
  prompt: string
  day: string
  flags: string[]
  status: string
  options?: ReadonlyArray<{ text: string }>
}

const RESOURCE_NOUN =
  /\b(security groups?|vpcs?|ec2 instances?|amis?|subnets?|lambda functions?|s3 buckets?|buckets?|instances?|vocabular(?:y|ies)|transcribe jobs?)\b/g

export function stemKey(prompt: string): string {
  return prompt
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function stemSkeleton(prompt: string): string {
  return stemKey(prompt).replace(RESOURCE_NOUN, 'resource')
}

function optionFingerprint(options: ReadonlyArray<{ text: string }> | undefined): string {
  if (!options || options.length === 0) return ''
  return options
    .map((option) => stemSkeleton(option.text))
    .sort()
    .join('|')
}

export function nearDuplicate(
  left: string,
  right: string,
  leftOptions?: ReadonlyArray<{ text: string }>,
  rightOptions?: ReadonlyArray<{ text: string }>,
): boolean {
  const a = stemKey(left)
  const b = stemKey(right)
  if (!a || !b) return false
  if (a === b) return true
  if (a.length >= 40 && b.length >= 40 && (a.includes(b) || b.includes(a))) return true
  const leftSkeleton = stemSkeleton(left)
  const rightSkeleton = stemSkeleton(right)
  if (leftSkeleton === rightSkeleton) return true
  if (
    leftSkeleton.length >= 40 &&
    rightSkeleton.length >= 40 &&
    (leftSkeleton.includes(rightSkeleton) || rightSkeleton.includes(leftSkeleton))
  ) {
    return true
  }
  const leftChoices = optionFingerprint(leftOptions)
  const rightChoices = optionFingerprint(rightOptions)
  if (
    leftChoices &&
    leftChoices === rightChoices &&
    leftSkeleton === rightSkeleton
  ) {
    return true
  }
  return false
}

/*
 * Balancing only ever rejects drafts. A question staff approved stays approved,
 * and still counts when the drafts around it are weighed.
 */

export function duplicateRejectIds(questions: readonly BalanceQuestion[]): string[] {
  const kept = questions.filter(
    (question) => question.status !== 'draft' && question.status !== 'rejected',
  )
  const reject: string[] = []
  for (const question of questions) {
    if (question.status !== 'draft') continue
    if (
      kept.some((row) =>
        nearDuplicate(row.prompt, question.prompt, row.options, question.options),
      )
    ) {
      reject.push(question.id)
      continue
    }
    kept.push(question)
  }
  return reject
}

export function recallRejectIds(questions: readonly BalanceQuestion[]): string[] {
  const remaining = questions.filter((question) => question.status !== 'rejected')
  const reject: string[] = []
  while (true) {
    const active = remaining.filter((question) => !reject.includes(question.id))
    const recall = active.filter((question) => question.flags.includes('simple-recall'))
    const maxRecall = Math.floor(active.length * WEEKLY_QUIZ_RECALL_MAX_RATIO)
    if (recall.length <= maxRecall) break
    const drop = recall.filter((question) => question.status === 'draft').at(-1)
    if (!drop) break
    reject.push(drop.id)
  }
  return reject
}

export function surplusRecallRejectIds(questions: readonly BalanceQuestion[]): string[] {
  const active = questions.filter((question) => question.status !== 'rejected')
  const applied = active.filter((question) => !question.flags.includes('simple-recall'))
  if (applied.length < WEEKLY_QUIZ_MIN_READY_COUNT) return []
  return active
    .filter((question) => question.status === 'draft' && question.flags.includes('simple-recall'))
    .map((question) => question.id)
}

export function weekGenerationReady(input: {
  daysWithFiles: readonly string[]
  questions: readonly BalanceQuestion[]
  minReady?: number
}): { ok: true } | { ok: false; reason: string } {
  const active = input.questions.filter((question) => question.status !== 'rejected')
  const minReady = input.minReady ?? WEEKLY_QUIZ_MIN_READY_COUNT
  const emptyDays = input.daysWithFiles.filter(
    (day) => !active.some((question) => question.day === day),
  )
  if (emptyDays.length > 0) {
    return { ok: false, reason: `no valid questions for ${emptyDays.join(', ')}` }
  }
  if (active.length < minReady) {
    return {
      ok: false,
      reason: `only ${active.length} candidates; need at least ${minReady}`,
    }
  }
  const recall = active.filter((question) => question.flags.includes('simple-recall'))
  const maxRecall = Math.floor(active.length * WEEKLY_QUIZ_RECALL_MAX_RATIO)
  if (recall.length > maxRecall) {
    return {
      ok: false,
      reason: `simple recall is ${recall.length} of ${active.length}; max is ${maxRecall}`,
    }
  }
  return { ok: true }
}
