import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  HEALTH_ALARMS,
  buildHealthReport,
  healthReportKeys,
  latestMetricValue,
  sumMetricValues,
} from './cohortHealth.ts'

test('the staff catalog covers every Foxtrot alarm and no student identifiers', () => {
  assert.equal(HEALTH_ALARMS.length, 27)
  const encoded = JSON.stringify(HEALTH_ALARMS)
  assert.equal(encoded.includes('email'), false)
  assert.equal(encoded.includes('owner'), false)
  assert.deepEqual(
    HEALTH_ALARMS.map((alarm) => alarm.id).sort(),
    [
      'bank-duration-p99',
      'bank-error-rate',
      'bank-throttles',
      'bedrock-tutor-throttles',
      'bedrock-weekly-quiz-throttles',
      'cohort-report-errors',
      'jeopardy-auth-denied',
      'jeopardy-error-rate',
      'jeopardy-join-failed',
      'jeopardy-midgame-void',
      'jeopardy-throttles',
      'pretoken-duration-p99',
      'pretoken-errors',
      'staff-group-on-student',
      'tutor-chat-latency-p99',
      'tutor-chat-timeouts',
      'tutor-error-rate',
      'tutor-throttles',
      'weekly-quiz-auth-denied',
      'weekly-quiz-duration-p99',
      'weekly-quiz-error-rate',
      'weekly-quiz-generate-errors',
      'weekly-quiz-generate-throttles',
      'weekly-quiz-generation-bedrock-failed',
      'weekly-quiz-generation-job-failed',
      'weekly-quiz-submit-failed',
      'weekly-quiz-throttles',
    ],
  )
})

test('missing CloudWatch points stay empty instead of reading as zero', () => {
  assert.equal(latestMetricValue([]), null)
  assert.equal(sumMetricValues([]), null)
  assert.equal(
    latestMetricValue([
      { timestamp: '2026-12-19T16:00:00.000Z', value: 1200 },
      { timestamp: '2026-12-19T16:05:00.000Z', value: 1800 },
    ]),
    1800,
  )
  assert.equal(
    sumMetricValues([
      { timestamp: '2026-12-19T16:00:00.000Z', value: 2 },
      { timestamp: '2026-12-19T16:05:00.000Z', value: 3 },
    ]),
    5,
  )
})

test('an alarm in ALARM makes the overview unhealthy and unknown alarms stay listed', () => {
  const report = buildHealthReport({
    generatedAt: '2026-12-19T17:00:00.000Z',
    alarms: [
      {
        name: 'aws-cert-study-foxtrot-tutor-chat-timeouts',
        state: 'ALARM',
        description: 'Three or more Bedrock tutor timeouts in 5 minutes.',
      },
      {
        name: 'aws-cert-study-foxtrot-bank-error-rate',
        state: 'OK',
      },
    ],
    metrics: {
      tutorInvocations: 12,
      tutorErrors: 1,
      tutorChatP99Ms: 2400,
      tutorTimeouts: 3,
      bankInvocations: 8,
      bankErrors: 0,
      bankDrawP99Ms: 900,
      currencyRejected: 1,
      pretokenErrors: 0,
      staffGroupOnStudent: 0,
      directoryLookupFailed: 0,
      staffGroupAddFailed: 0,
      bedrockThrottles: 0,
      weeklyQuizInvocations: 4,
      weeklyQuizErrors: 0,
      weeklyQuizGenerateErrors: 0,
      weeklyQuizSubmitFailed: 0,
      weeklyQuizGenerationFailed: 0,
    },
  })
  assert.equal(report.healthy, false)
  assert.equal(report.alarmCount, 1)
  assert.equal(report.alarms.find((alarm) => alarm.id === 'tutor-chat-timeouts')?.state, 'ALARM')
  assert.equal(report.alarms.find((alarm) => alarm.id === 'pretoken-errors')?.state, 'INSUFFICIENT_DATA')
  assert.equal(report.tutor.chatP99Ms, 2400)
  assert.equal(report.signIn.staffGroupOnStudent, 0)
  assert.deepEqual(Object.keys(report).sort(), [...healthReportKeys()].sort())
})

test('all known alarms OK is healthy even when a metric has no datapoints yet', () => {
  const report = buildHealthReport({
    generatedAt: '2026-12-19T17:00:00.000Z',
    alarms: HEALTH_ALARMS.map((alarm) => ({
      name: `aws-cert-study-foxtrot-${alarm.id}`,
      state: 'OK',
    })),
    metrics: {
      tutorInvocations: null,
      tutorErrors: null,
      tutorChatP99Ms: null,
      tutorTimeouts: null,
      bankInvocations: null,
      bankErrors: null,
      bankDrawP99Ms: null,
      currencyRejected: null,
      pretokenErrors: null,
      staffGroupOnStudent: null,
      directoryLookupFailed: null,
      staffGroupAddFailed: null,
      bedrockThrottles: null,
      weeklyQuizInvocations: null,
      weeklyQuizErrors: null,
      weeklyQuizGenerateErrors: null,
      weeklyQuizSubmitFailed: null,
      weeklyQuizGenerationFailed: null,
    },
  })
  assert.equal(report.healthy, true)
  assert.equal(report.okCount, 27)
  assert.equal(report.tutor.chatP99Ms, null)
})
