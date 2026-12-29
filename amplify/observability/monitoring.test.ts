import assert from 'node:assert/strict'
import { test } from 'node:test'
import { App, Stack } from 'aws-cdk-lib'
import { Match, Template } from 'aws-cdk-lib/assertions'
import { Code, Function, Runtime } from 'aws-cdk-lib/aws-lambda'
import { addStudyMonitoring, parseAlarmEmails } from './monitoring.ts'

function fakeFn(stack: Stack, id: string) {
  return new Function(stack, id, {
    runtime: Runtime.NODEJS_20_X,
    handler: 'index.handler',
    code: Code.fromInline('exports.handler = async () => {}'),
  })
}

function synth() {
  const stack = new Stack(new App(), 'observability')
  addStudyMonitoring(stack, {
    alarmEmails: ['ops@example.com', 'ta@example.com'],
    tutor: fakeFn(stack, 'Tutor'),
    bankReview: fakeFn(stack, 'Bank'),
    preToken: fakeFn(stack, 'PreToken'),
    cohortProgress: fakeFn(stack, 'Cohort'),
    jeopardy: fakeFn(stack, 'Jeopardy'),
    weeklyQuiz: fakeFn(stack, 'WeeklyQuiz'),
    weeklyQuizGenerate: fakeFn(stack, 'WeeklyQuizGenerate'),
    weeklyQuizModel: 'amazon.nova-pro-v1:0',
    tutorChatModel: 'amazon.nova-pro-v1:0',
  })
  return Template.fromStack(stack)
}

test('parseAlarmEmails refuses an empty or malformed list', () => {
  assert.throws(() => parseAlarmEmails(undefined), /ALARM_EMAILS/)
  assert.throws(() => parseAlarmEmails(' , '), /ALARM_EMAILS/)
  assert.throws(() => parseAlarmEmails('ops@example.com,not-an-email'), /ALARM_EMAILS/)
  assert.deepEqual(parseAlarmEmails(' ops@example.com , ta@example.com '), [
    'ops@example.com',
    'ta@example.com',
  ])
})

test('monitoring creates 27 alarms that all notify the topic', () => {
  const template = synth()
  template.resourceCountIs('AWS::CloudWatch::Alarm', 27)
  template.resourceCountIs('AWS::SNS::Subscription', 2)
  template.hasResourceProperties('AWS::SNS::Topic', { TopicName: 'aws-cert-study-foxtrot-alarms' })
  const alarms = template.findResources('AWS::CloudWatch::Alarm')
  for (const [id, alarm] of Object.entries(alarms)) {
    const props = alarm.Properties as { AlarmName: string; AlarmActions: unknown[]; OKActions: unknown[] }
    assert.match(props.AlarmName, /^aws-cert-study-foxtrot-[a-z0-9-]+$/, id)
    assert.equal(props.AlarmActions.length, 1, id)
    assert.equal(props.OKActions.length, 1, id)
  }
})

test('the topic policy lets only this cohort\'s CloudWatch alarms publish, over TLS', () => {
  synth().hasResourceProperties('AWS::SNS::TopicPolicy', {
    PolicyDocument: {
      Statement: Match.arrayWith([
        Match.objectLike({ Effect: 'Deny', Condition: { Bool: { 'aws:SecureTransport': 'false' } } }),
        Match.objectLike({
          Effect: 'Allow',
          Principal: { Service: 'cloudwatch.amazonaws.com' },
          Action: 'sns:Publish',
          Condition: Match.objectLike({ ArnLike: Match.anyValue(), StringEquals: Match.anyValue() }),
        }),
      ]),
    },
  })
})

test('the Student staff-group canary alarms on a single sign-in', () => {
  synth().hasResourceProperties('AWS::CloudWatch::Alarm', {
    AlarmName: 'aws-cert-study-foxtrot-staff-group-on-student',
    Namespace: 'AwsCertStudy',
    MetricName: 'StaffGroupOnStudent',
    Dimensions: [{ Name: 'Function', Value: 'pre-token-generation' }],
    Threshold: 1,
    EvaluationPeriods: 1,
    TreatMissingData: 'notBreaching',
  })
})

test('Jeopardy Lambda has error, throttle, and custom metric alarms', () => {
  const template = synth()
  for (const id of [
    'aws-cert-study-foxtrot-jeopardy-error-rate',
    'aws-cert-study-foxtrot-jeopardy-throttles',
    'aws-cert-study-foxtrot-jeopardy-auth-denied',
    'aws-cert-study-foxtrot-jeopardy-join-failed',
    'aws-cert-study-foxtrot-jeopardy-midgame-void',
  ]) {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', { AlarmName: id })
  }
  template.hasResourceProperties('AWS::CloudWatch::Alarm', {
    AlarmName: 'aws-cert-study-foxtrot-jeopardy-auth-denied',
    Namespace: 'AwsCertStudy',
    MetricName: 'AuthDenied',
    Dimensions: [{ Name: 'Function', Value: 'jeopardy' }],
  })
})

test('Weekly quiz Lambdas have error, generation, and Bedrock alarms', () => {
  const template = synth()
  for (const id of [
    'aws-cert-study-foxtrot-weekly-quiz-error-rate',
    'aws-cert-study-foxtrot-weekly-quiz-throttles',
    'aws-cert-study-foxtrot-weekly-quiz-submit-failed',
    'aws-cert-study-foxtrot-weekly-quiz-generation-job-failed',
    'aws-cert-study-foxtrot-bedrock-weekly-quiz-throttles',
  ]) {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', { AlarmName: id })
  }
})

test('the dashboard is named for the cohort', () => {
  synth().hasResourceProperties('AWS::CloudWatch::Dashboard', {
    DashboardName: 'aws-cert-study-foxtrot',
    DashboardBody: Match.anyValue(),
  })
})
