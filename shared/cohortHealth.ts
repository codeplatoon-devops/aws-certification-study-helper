/**
 * Staff health snapshot for Cohort reports. Callers pass CloudWatch alarm
 * states and already-aggregated metrics. No student identifiers enter this module.
 */

export const ALARM_PREFIX = 'aws-cert-study-foxtrot'

export type AlarmState = 'OK' | 'ALARM' | 'INSUFFICIENT_DATA'

export type HealthAlarmDef = {
  id: string
  label: string
  area:
    | 'Tutor'
    | 'Question bank'
    | 'Sign-in'
    | 'Cohort reports'
    | 'Jeopardy'
    | 'Weekly quiz'
    | 'Bedrock'
}

export const HEALTH_ALARMS: readonly HealthAlarmDef[] = [
  { id: 'tutor-error-rate', label: 'Tutor error rate', area: 'Tutor' },
  { id: 'tutor-chat-latency-p99', label: 'Tutor chat p99', area: 'Tutor' },
  { id: 'tutor-throttles', label: 'Tutor throttles', area: 'Tutor' },
  { id: 'tutor-chat-timeouts', label: 'Tutor timeouts', area: 'Tutor' },
  { id: 'bank-error-rate', label: 'Question bank error rate', area: 'Question bank' },
  { id: 'bank-duration-p99', label: 'Question bank p99', area: 'Question bank' },
  { id: 'bank-throttles', label: 'Question bank throttles', area: 'Question bank' },
  { id: 'pretoken-errors', label: 'Sign-in trigger errors', area: 'Sign-in' },
  { id: 'pretoken-duration-p99', label: 'Sign-in trigger p99', area: 'Sign-in' },
  { id: 'staff-group-on-student', label: 'Student holding a staff group', area: 'Sign-in' },
  { id: 'cohort-report-errors', label: 'Cohort report errors', area: 'Cohort reports' },
  { id: 'jeopardy-error-rate', label: 'Jeopardy error rate', area: 'Jeopardy' },
  { id: 'jeopardy-throttles', label: 'Jeopardy throttles', area: 'Jeopardy' },
  { id: 'jeopardy-auth-denied', label: 'Jeopardy auth denied', area: 'Jeopardy' },
  { id: 'jeopardy-join-failed', label: 'Jeopardy join failed', area: 'Jeopardy' },
  { id: 'jeopardy-midgame-void', label: 'Jeopardy mid-game void', area: 'Jeopardy' },
  { id: 'bedrock-tutor-throttles', label: 'Bedrock tutor throttles', area: 'Bedrock' },
  { id: 'weekly-quiz-error-rate', label: 'Weekly quiz error rate', area: 'Weekly quiz' },
  { id: 'weekly-quiz-throttles', label: 'Weekly quiz throttles', area: 'Weekly quiz' },
  { id: 'weekly-quiz-duration-p99', label: 'Weekly quiz p99', area: 'Weekly quiz' },
  { id: 'weekly-quiz-auth-denied', label: 'Weekly quiz auth denied', area: 'Weekly quiz' },
  { id: 'weekly-quiz-submit-failed', label: 'Weekly quiz submit failed', area: 'Weekly quiz' },
  { id: 'weekly-quiz-generate-errors', label: 'Quiz generation errors', area: 'Weekly quiz' },
  { id: 'weekly-quiz-generate-throttles', label: 'Quiz generation throttles', area: 'Weekly quiz' },
  { id: 'weekly-quiz-generation-job-failed', label: 'Quiz generation job failed', area: 'Weekly quiz' },
  {
    id: 'weekly-quiz-generation-bedrock-failed',
    label: 'Quiz generation Bedrock failed',
    area: 'Weekly quiz',
  },
  { id: 'bedrock-weekly-quiz-throttles', label: 'Bedrock quiz throttles', area: 'Bedrock' },
]

export type MetricPoint = {
  timestamp: string
  value: number
}

export type HealthMetrics = {
  tutorInvocations: number | null
  tutorErrors: number | null
  tutorChatP99Ms: number | null
  tutorTimeouts: number | null
  bankInvocations: number | null
  bankErrors: number | null
  bankDrawP99Ms: number | null
  currencyRejected: number | null
  pretokenErrors: number | null
  staffGroupOnStudent: number | null
  directoryLookupFailed: number | null
  staffGroupAddFailed: number | null
  bedrockThrottles: number | null
  weeklyQuizInvocations: number | null
  weeklyQuizErrors: number | null
  weeklyQuizGenerateErrors: number | null
  weeklyQuizSubmitFailed: number | null
  weeklyQuizGenerationFailed: number | null
}

export type HealthAlarm = HealthAlarmDef & {
  state: AlarmState
  description: string | null
}

export type CohortHealthReport = {
  generatedAt: string
  healthy: boolean
  okCount: number
  alarmCount: number
  unknownCount: number
  alarms: HealthAlarm[]
  tutor: {
    invocations: number | null
    errors: number | null
    chatP99Ms: number | null
    timeouts: number | null
  }
  bank: {
    invocations: number | null
    errors: number | null
    drawP99Ms: number | null
    currencyRejected: number | null
  }
  signIn: {
    errors: number | null
    staffGroupOnStudent: number | null
    directoryLookupFailed: number | null
    staffGroupAddFailed: number | null
  }
  bedrock: {
    throttles: number | null
  }
  weeklyQuiz: {
    invocations: number | null
    errors: number | null
    generateErrors: number | null
    submitFailed: number | null
    generationFailed: number | null
  }
}

const REPORT_KEYS = [
  'generatedAt',
  'healthy',
  'okCount',
  'alarmCount',
  'unknownCount',
  'alarms',
  'tutor',
  'bank',
  'signIn',
  'bedrock',
  'weeklyQuiz',
] as const

export function healthReportKeys(): readonly string[] {
  return REPORT_KEYS
}

export function latestMetricValue(points: readonly MetricPoint[]): number | null {
  if (points.length === 0) return null
  const latest = [...points].sort((a, b) => a.timestamp.localeCompare(b.timestamp)).at(-1)
  return latest && Number.isFinite(latest.value) ? latest.value : null
}

export function sumMetricValues(points: readonly MetricPoint[]): number | null {
  if (points.length === 0) return null
  return points.reduce((sum, point) => sum + (Number.isFinite(point.value) ? point.value : 0), 0)
}

function asAlarmState(value: string | undefined): AlarmState {
  if (value === 'OK' || value === 'ALARM' || value === 'INSUFFICIENT_DATA') return value
  return 'INSUFFICIENT_DATA'
}

export function buildHealthReport(input: {
  generatedAt: string
  alarms: Array<{ name: string; state: string; description?: string }>
  metrics: HealthMetrics
}): CohortHealthReport {
  const byId = new Map(
    input.alarms.map((alarm) => [
      alarm.name.startsWith(`${ALARM_PREFIX}-`)
        ? alarm.name.slice(ALARM_PREFIX.length + 1)
        : alarm.name,
      alarm,
    ]),
  )
  const alarms: HealthAlarm[] = HEALTH_ALARMS.map((def) => {
    const live = byId.get(def.id)
    return {
      ...def,
      state: asAlarmState(live?.state),
      description: live?.description?.trim() || null,
    }
  })
  const alarmCount = alarms.filter((alarm) => alarm.state === 'ALARM').length
  const okCount = alarms.filter((alarm) => alarm.state === 'OK').length
  const unknownCount = alarms.length - alarmCount - okCount
  return {
    generatedAt: input.generatedAt,
    healthy: alarmCount === 0 && unknownCount === 0,
    okCount,
    alarmCount,
    unknownCount,
    alarms,
    tutor: {
      invocations: input.metrics.tutorInvocations,
      errors: input.metrics.tutorErrors,
      chatP99Ms: input.metrics.tutorChatP99Ms,
      timeouts: input.metrics.tutorTimeouts,
    },
    bank: {
      invocations: input.metrics.bankInvocations,
      errors: input.metrics.bankErrors,
      drawP99Ms: input.metrics.bankDrawP99Ms,
      currencyRejected: input.metrics.currencyRejected,
    },
    signIn: {
      errors: input.metrics.pretokenErrors,
      staffGroupOnStudent: input.metrics.staffGroupOnStudent,
      directoryLookupFailed: input.metrics.directoryLookupFailed,
      staffGroupAddFailed: input.metrics.staffGroupAddFailed,
    },
    bedrock: {
      throttles: input.metrics.bedrockThrottles,
    },
    weeklyQuiz: {
      invocations: input.metrics.weeklyQuizInvocations,
      errors: input.metrics.weeklyQuizErrors,
      generateErrors: input.metrics.weeklyQuizGenerateErrors,
      submitFailed: input.metrics.weeklyQuizSubmitFailed,
      generationFailed: input.metrics.weeklyQuizGenerationFailed,
    },
  }
}
