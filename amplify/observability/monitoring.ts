import { Duration, type Stack } from 'aws-cdk-lib'
import {
  Alarm,
  AlarmStatusWidget,
  ComparisonOperator,
  Dashboard,
  GraphWidget,
  MathExpression,
  Metric,
  TextWidget,
  TreatMissingData,
  type IMetric,
} from 'aws-cdk-lib/aws-cloudwatch'
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions'
import { PolicyStatement, ServicePrincipal } from 'aws-cdk-lib/aws-iam'
import type { IFunction } from 'aws-cdk-lib/aws-lambda'
import { Topic } from 'aws-cdk-lib/aws-sns'
import { EmailSubscription } from 'aws-cdk-lib/aws-sns-subscriptions'
import { METRIC_NAMESPACE } from '../functions/shared/metrics.ts'

const PREFIX = 'aws-cert-study-foxtrot'

export type StudyMonitoringProps = {
  alarmEmails: string[]
  tutor: IFunction
  bankReview: IFunction
  preToken: IFunction
  cohortProgress: IFunction
  jeopardy: IFunction
  weeklyQuiz: IFunction
  weeklyQuizGenerate: IFunction
  weeklyQuizModel: string
  tutorChatModel: string
}

/** Comma-separated ALARM_EMAILS. Synth refuses to build alarms nobody receives. */
export function parseAlarmEmails(raw: string | undefined): string[] {
  const emails = (raw ?? '')
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean)
  const bad = emails.filter((e) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))
  if (emails.length === 0 || bad.length > 0) {
    throw new Error(
      'Set ALARM_EMAILS to one or more comma-separated addresses before deploying. Refusing to create alarms with no recipient.',
    )
  }
  return emails
}

function appMetric(fn: string, name: string, statistic: string, period: Duration): Metric {
  return new Metric({
    namespace: METRIC_NAMESPACE,
    metricName: name,
    dimensionsMap: { Function: fn },
    statistic,
    period,
  })
}

function errorRate(fn: IFunction): IMetric {
  return new MathExpression({
    // Below 5 calls a minute one failed call would read as 20-100 percent.
    expression: 'IF(invocations >= 5, errors * 100 / invocations, 0)',
    usingMetrics: {
      errors: fn.metricErrors({ period: Duration.minutes(1) }),
      invocations: fn.metricInvocations({ period: Duration.minutes(1) }),
    },
    period: Duration.minutes(1),
    label: 'Error rate (%)',
  })
}

export function addStudyMonitoring(stack: Stack, props: StudyMonitoringProps) {
  const topic = new Topic(stack, 'AlarmTopic', {
    topicName: `${PREFIX}-alarms`,
    displayName: 'AWS Cert Study Foxtrot alarms',
    enforceSSL: true,
  })
  // enforceSSL writes a topic policy with only a Deny, which drops the SNS
  // default allow. CloudWatch alarms need an explicit publish grant.
  topic.addToResourcePolicy(
    new PolicyStatement({
      sid: 'AllowStudyAlarmsPublish',
      principals: [new ServicePrincipal('cloudwatch.amazonaws.com')],
      actions: ['sns:Publish'],
      resources: [topic.topicArn],
      conditions: {
        StringEquals: { 'aws:SourceAccount': stack.account },
        ArnLike: {
          'aws:SourceArn': `arn:${stack.partition}:cloudwatch:${stack.region}:${stack.account}:alarm:${PREFIX}-*`,
        },
      },
    }),
  )
  for (const email of props.alarmEmails) {
    topic.addSubscription(new EmailSubscription(email))
  }
  const action = new SnsAction(topic)

  // 1-minute periods, 2 of 3 breaching, silence is healthy.
  const sustained = {
    evaluationPeriods: 3,
    datapointsToAlarm: 2,
    treatMissingData: TreatMissingData.NOT_BREACHING,
  }
  // Any single occurrence in 5 minutes.
  const immediate = {
    evaluationPeriods: 1,
    datapointsToAlarm: 1,
    treatMissingData: TreatMissingData.NOT_BREACHING,
  }
  const fiveMin = Duration.minutes(5)
  const alarms: Alarm[] = []
  const add = (id: string, alarm: Omit<ConstructorParameters<typeof Alarm>[2], 'alarmName'>) => {
    const created = new Alarm(stack, id, { ...alarm, alarmName: `${PREFIX}-${id}` })
    created.addAlarmAction(action)
    created.addOkAction(action)
    alarms.push(created)
    return created
  }

  const { tutor, bankReview, preToken, cohortProgress, jeopardy, weeklyQuiz, weeklyQuizGenerate } =
    props

  add('tutor-error-rate', {
    alarmDescription: 'Tutor Lambda error rate above 5 percent.',
    metric: errorRate(tutor),
    threshold: 5,
    comparisonOperator: ComparisonOperator.GREATER_THAN_THRESHOLD,
    ...sustained,
  })
  // Tutor chat only. AppSync cuts the request at about 26 s; Lambda timeout is 30 s.
  add('tutor-chat-latency-p99', {
    alarmDescription: 'Tutor chat p99 above 25 s. AppSync cuts the request at about 26 s.',
    metric: appMetric('xai-study', 'TutorChatLatencyMs', 'p99', Duration.minutes(1)),
    threshold: 25_000,
    comparisonOperator: ComparisonOperator.GREATER_THAN_THRESHOLD,
    ...sustained,
  })
  add('tutor-throttles', {
    alarmDescription: 'Tutor Lambda throttled.',
    metric: tutor.metricThrottles({ period: Duration.minutes(1) }),
    threshold: 1,
    comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    ...sustained,
  })
  add('tutor-chat-timeouts', {
    alarmDescription: 'Three or more Bedrock tutor timeouts in 5 minutes.',
    metric: appMetric('xai-study', 'TutorChatTimeout', 'Sum', fiveMin),
    threshold: 3,
    comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    ...immediate,
  })

  add('bank-error-rate', {
    alarmDescription: 'Question bank Lambda error rate above 5 percent.',
    metric: errorRate(bankReview),
    threshold: 5,
    comparisonOperator: ComparisonOperator.GREATER_THAN_THRESHOLD,
    ...sustained,
  })
  add('bank-duration-p99', {
    alarmDescription: 'Question bank p99 above 15 s. Draws stop currency checks at 12 s.',
    metric: bankReview.metricDuration({ statistic: 'p99', period: Duration.minutes(1) }),
    threshold: 15_000,
    comparisonOperator: ComparisonOperator.GREATER_THAN_THRESHOLD,
    ...sustained,
  })
  add('bank-throttles', {
    alarmDescription: 'Question bank Lambda throttled.',
    metric: bankReview.metricThrottles({ period: Duration.minutes(1) }),
    threshold: 1,
    comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    ...sustained,
  })

  add('pretoken-errors', {
    alarmDescription: 'Pre-token trigger failed. Sign-in fails when this Lambda errors.',
    metric: preToken.metricErrors({ period: fiveMin }),
    threshold: 1,
    comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    ...immediate,
  })
  add('pretoken-duration-p99', {
    alarmDescription: 'Pre-token p99 above 3 s. Cognito fails the trigger at 5 s.',
    metric: preToken.metricDuration({ statistic: 'p99', period: Duration.minutes(1) }),
    threshold: 3_000,
    comparisonOperator: ComparisonOperator.GREATER_THAN_THRESHOLD,
    ...sustained,
  })
  add('staff-group-on-student', {
    alarmDescription:
      'A Student signed in while holding bank-reviewers or cohort-reports. Remove the group in Cognito.',
    metric: appMetric('pre-token-generation', 'StaffGroupOnStudent', 'Sum', fiveMin),
    threshold: 1,
    comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    ...immediate,
  })

  add('cohort-report-errors', {
    alarmDescription: 'Cohort reports Lambda failed.',
    metric: cohortProgress.metricErrors({ period: fiveMin }),
    threshold: 1,
    comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    ...immediate,
  })

  add('jeopardy-error-rate', {
    alarmDescription: 'Jeopardy Lambda error rate above 5 percent.',
    metric: errorRate(jeopardy),
    threshold: 5,
    comparisonOperator: ComparisonOperator.GREATER_THAN_THRESHOLD,
    ...sustained,
  })
  add('jeopardy-throttles', {
    alarmDescription: 'Jeopardy Lambda throttled.',
    metric: jeopardy.metricThrottles({ period: Duration.minutes(1) }),
    threshold: 1,
    comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    ...sustained,
  })
  add('jeopardy-auth-denied', {
    alarmDescription: 'Jeopardy authorization or roster denial.',
    metric: appMetric('jeopardy', 'AuthDenied', 'Sum', fiveMin),
    threshold: 5,
    comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    ...immediate,
  })
  add('jeopardy-join-failed', {
    alarmDescription: 'Repeated invalid Jeopardy join attempts.',
    metric: appMetric('jeopardy', 'JoinFailed', 'Sum', fiveMin),
    threshold: 10,
    comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    ...immediate,
  })
  add('jeopardy-midgame-void', {
    alarmDescription: 'Jeopardy round voided because a bank item retired mid-game.',
    metric: appMetric('jeopardy', 'MidGameVoid', 'Sum', fiveMin),
    threshold: 1,
    comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    ...immediate,
  })

  // After the Nova Pro application profile is deployed, confirm in CloudWatch
  // whether AWS/Bedrock ModelId is the foundation model or the profile id.
  const bedrockThrottles = new Metric({
    namespace: 'AWS/Bedrock',
    metricName: 'InvocationThrottles',
    dimensionsMap: { ModelId: props.tutorChatModel },
    statistic: 'Sum',
    period: fiveMin,
  })
  add('bedrock-tutor-throttles', {
    alarmDescription: `Bedrock throttled ${props.tutorChatModel}.`,
    metric: bedrockThrottles,
    threshold: 1,
    comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    ...immediate,
  })

  add('weekly-quiz-error-rate', {
    alarmDescription: 'Weekly quiz Lambda error rate above 5 percent.',
    metric: errorRate(weeklyQuiz),
    threshold: 5,
    comparisonOperator: ComparisonOperator.GREATER_THAN_THRESHOLD,
    ...sustained,
  })
  add('weekly-quiz-throttles', {
    alarmDescription: 'Weekly quiz Lambda throttled.',
    metric: weeklyQuiz.metricThrottles({ period: Duration.minutes(1) }),
    threshold: 1,
    comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    ...sustained,
  })
  add('weekly-quiz-duration-p99', {
    alarmDescription: 'Weekly quiz p99 above 15 s. AppSync cuts the request at about 26 s.',
    metric: weeklyQuiz.metricDuration({ statistic: 'p99', period: Duration.minutes(1) }),
    threshold: 15_000,
    comparisonOperator: ComparisonOperator.GREATER_THAN_THRESHOLD,
    ...sustained,
  })
  add('weekly-quiz-auth-denied', {
    alarmDescription: 'Weekly quiz authorization or roster denial.',
    metric: appMetric('weekly-quiz', 'WeeklyQuizAuthDenied', 'Sum', fiveMin),
    threshold: 5,
    comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    ...immediate,
  })
  add('weekly-quiz-submit-failed', {
    alarmDescription: 'Weekly quiz submit failed.',
    metric: appMetric('weekly-quiz', 'WeeklyQuizSubmitFailed', 'Sum', fiveMin),
    threshold: 1,
    comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    ...immediate,
  })
  add('weekly-quiz-generate-errors', {
    alarmDescription: 'Weekly quiz generation Lambda failed.',
    metric: weeklyQuizGenerate.metricErrors({ period: fiveMin }),
    threshold: 1,
    comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    ...immediate,
  })
  add('weekly-quiz-generate-throttles', {
    alarmDescription: 'Weekly quiz generation Lambda throttled.',
    metric: weeklyQuizGenerate.metricThrottles({ period: Duration.minutes(1) }),
    threshold: 1,
    comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    ...sustained,
  })
  add('weekly-quiz-generation-job-failed', {
    alarmDescription: 'A weekly quiz generation job failed.',
    metric: appMetric('weekly-quiz-generate', 'GenerationJobFailed', 'Sum', fiveMin),
    threshold: 1,
    comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    ...immediate,
  })
  add('weekly-quiz-generation-bedrock-failed', {
    alarmDescription: 'Bedrock failed while generating a weekly quiz.',
    metric: appMetric('weekly-quiz-generate', 'GenerationBedrockFailed', 'Sum', fiveMin),
    threshold: 1,
    comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    ...immediate,
  })
  const weeklyQuizBedrockThrottles = new Metric({
    namespace: 'AWS/Bedrock',
    metricName: 'InvocationThrottles',
    dimensionsMap: { ModelId: props.weeklyQuizModel },
    statistic: 'Sum',
    period: fiveMin,
  })
  add('bedrock-weekly-quiz-throttles', {
    alarmDescription: `Bedrock throttled weekly quiz generation (${props.weeklyQuizModel}).`,
    metric: weeklyQuizBedrockThrottles,
    threshold: 1,
    comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
    ...immediate,
  })

  const dashboard = new Dashboard(stack, 'Dashboard', {
    dashboardName: PREFIX,
    start: '-PT8H',
  })
  const lambdas: Array<[string, IFunction]> = [
    ['Tutor', tutor],
    ['Question bank', bankReview],
    ['Pre-token', preToken],
    ['Cohort reports', cohortProgress],
    ['Jeopardy', jeopardy],
    ['Weekly quiz', weeklyQuiz],
    ['Weekly quiz generate', weeklyQuizGenerate],
  ]
  dashboard.addWidgets(
    new TextWidget({
      width: 24,
      height: 1,
      markdown: '# AWS Cert Study Foxtrot - health',
    }),
  )
  dashboard.addWidgets(
    ...lambdas.map(
      ([title, fn]) =>
        new GraphWidget({
          width: 6,
          height: 6,
          title: `${title}: invocations, errors`,
          left: [fn.metricInvocations({ period: fiveMin }), fn.metricErrors({ period: fiveMin })],
          right: [fn.metricDuration({ statistic: 'p99', period: fiveMin })],
        }),
    ),
  )
  dashboard.addWidgets(
    new GraphWidget({
      width: 8,
      height: 6,
      title: 'Tutor chat latency and timeouts',
      left: [
        appMetric('xai-study', 'TutorChatLatencyMs', 'p50', fiveMin),
        appMetric('xai-study', 'TutorChatLatencyMs', 'p99', fiveMin),
      ],
      right: [appMetric('xai-study', 'TutorChatTimeout', 'Sum', fiveMin)],
    }),
    new GraphWidget({
      width: 8,
      height: 6,
      title: 'Bank draws and currency',
      left: [
        appMetric('bank-review', 'BankDrawLatencyMs', 'p50', fiveMin),
        appMetric('bank-review', 'BankDrawLatencyMs', 'p99', fiveMin),
      ],
      right: [
        appMetric('bank-review', 'CurrencyRejected', 'Sum', fiveMin),
        appMetric('bank-review', 'CurrencyPersistFailed', 'Sum', fiveMin),
      ],
    }),
    new GraphWidget({
      width: 8,
      height: 6,
      title: 'Sign-in staff groups',
      left: [
        appMetric('pre-token-generation', 'StaffGroupOnStudent', 'Sum', fiveMin),
        appMetric('pre-token-generation', 'StaffGroupAddFailed', 'Sum', fiveMin),
        appMetric('pre-token-generation', 'DirectoryLookupFailed', 'Sum', fiveMin),
      ],
    }),
  )
  dashboard.addWidgets(
    new GraphWidget({
      width: 12,
      height: 6,
      title: 'Jeopardy denials, joins, voids',
      left: [
        appMetric('jeopardy', 'AuthDenied', 'Sum', fiveMin),
        appMetric('jeopardy', 'JoinFailed', 'Sum', fiveMin),
        appMetric('jeopardy', 'JoinRateLimited', 'Sum', fiveMin),
      ],
      right: [appMetric('jeopardy', 'MidGameVoid', 'Sum', fiveMin)],
    }),
    new GraphWidget({
      width: 12,
      height: 6,
      title: `Bedrock ${props.tutorChatModel}`,
      left: [
        new Metric({
          namespace: 'AWS/Bedrock',
          metricName: 'Invocations',
          dimensionsMap: { ModelId: props.tutorChatModel },
          statistic: 'Sum',
          period: fiveMin,
        }),
        bedrockThrottles,
      ],
      right: [
        new Metric({
          namespace: 'AWS/Bedrock',
          metricName: 'InvocationLatency',
          dimensionsMap: { ModelId: props.tutorChatModel },
          statistic: 'p99',
          period: fiveMin,
        }),
      ],
    }),
    new GraphWidget({
      width: 12,
      height: 6,
      title: 'Weekly quiz generation and submits',
      left: [
        appMetric('weekly-quiz-generate', 'GenerationJobFailed', 'Sum', fiveMin),
        appMetric('weekly-quiz-generate', 'GenerationBedrockFailed', 'Sum', fiveMin),
        appMetric('weekly-quiz', 'WeeklyQuizSubmitFailed', 'Sum', fiveMin),
        appMetric('weekly-quiz', 'WeeklyQuizAuthDenied', 'Sum', fiveMin),
      ],
      right: [
        appMetric('weekly-quiz-generate', 'WeeklyQuizGenerationLatencyMs', 'p99', fiveMin),
        appMetric('weekly-quiz', 'WeeklyQuizLatencyMs', 'p99', fiveMin),
      ],
    }),
    new AlarmStatusWidget({ width: 12, height: 6, title: 'Alarms', alarms }),
  )

  return { topic, alarms, dashboard }
}
