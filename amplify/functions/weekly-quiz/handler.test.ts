import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { resultTtlEpoch } from '../../../shared/weeklyQuiz/constants.ts'
import { memoryWeeklyQuizStore } from '../shared/weeklyQuizStore/memoryStore.ts'
import { handler } from './handler.ts'

process.env.WEEKLY_QUIZ_STORE = 'memory'
process.env.WEEKLY_QUIZ_ENABLED = '1'

const staff = {
  sub: 'staff-1',
  username: 'IDC_instructor1',
  groups: ['bank-reviewers', 'cohort-reports'],
}
const student = {
  sub: 'student-1',
  username: 'IDC_ada',
  groups: [],
}

function event(
  fieldName: string,
  args: Record<string, unknown>,
  identity: Record<string, unknown>,
) {
  return { info: { fieldName }, arguments: args, identity }
}

beforeEach(() => {
  memoryWeeklyQuizStore.reset()
  memoryWeeklyQuizStore.members.set('foxtrot#ada', {
    id: 'foxtrot#ada',
    cohortId: 'foxtrot',
    username: 'ada',
    status: 'active',
    ttl: resultTtlEpoch(),
  })
  memoryWeeklyQuizStore.curriculumFiles.set(
    'foxtrot/7/Day1-TF_Intro/lessons/plan.md',
    'Terraform plan output can show a replacement when a force-new attribute changes.',
  )
})

test('generation drafts questions and students never see keys before submit', async () => {
  const job = (await handler(
    event('startWeeklyQuizGeneration', { week: 7 }, staff),
  )) as { id: string; status: string }
  assert.equal(job.status, 'ready')
  const drafts = (await handler(
    event('listWeeklyQuizQuestions', { week: 7 }, staff),
  )) as Array<{ id: string; status: string }>
  assert.ok(drafts.length > 0)
  for (let i = 0; i < 12; i += 1) {
    const source = drafts[0]
    memoryWeeklyQuizStore.questions.set(`seed-${i}`, {
      ...memoryWeeklyQuizStore.questions.get(source.id)!,
      id: `seed-${i}`,
      status: 'approved',
    })
  }
  for (const draft of drafts) {
    await handler(event('reviewWeeklyQuizQuestion', { questionId: draft.id, action: 'reject' }, staff))
  }
  const released = (await handler(event('releaseWeeklyQuiz', { week: 7 }, staff))) as {
    id: string
  }
  const started = (await handler(
    event('startWeeklyQuizAttempt', { releaseId: released.id }, student),
  )) as { questions: Array<{ correctOptionId?: string }>; submitted: boolean }
  assert.equal(started.submitted, false)
  assert.equal(started.questions[0]?.correctOptionId, undefined)
  const submitted = (await handler(
    event('submitWeeklyQuizAttempt', { releaseId: released.id }, student),
  )) as { submitted: boolean; questions: Array<{ correctOptionId?: string }> }
  assert.equal(submitted.submitted, true)
  assert.ok(submitted.questions[0]?.correctOptionId)
})

test('a second submit returns the same scored attempt', async () => {
  const job = (await handler(
    event('startWeeklyQuizGeneration', { week: 7 }, staff),
  )) as { id: string }
  assert.ok(job.id)
  const drafts = (await handler(
    event('listWeeklyQuizQuestions', { week: 7 }, staff),
  )) as Array<{ id: string }>
  for (let i = 0; i < 12; i += 1) {
    memoryWeeklyQuizStore.questions.set(`seed-${i}`, {
      ...memoryWeeklyQuizStore.questions.get(drafts[0].id)!,
      id: `seed-${i}`,
      status: 'approved',
    })
  }
  for (const draft of drafts) {
    await handler(event('reviewWeeklyQuizQuestion', { questionId: draft.id, action: 'reject' }, staff))
  }
  const released = (await handler(event('releaseWeeklyQuiz', { week: 7 }, staff))) as {
    id: string
  }
  await handler(event('startWeeklyQuizAttempt', { releaseId: released.id }, student))
  const first = (await handler(
    event('submitWeeklyQuizAttempt', { releaseId: released.id }, student),
  )) as { submitted: boolean; correct: number; total: number }
  const second = (await handler(
    event('submitWeeklyQuizAttempt', { releaseId: released.id }, student),
  )) as { submitted: boolean; correct: number; total: number }
  assert.equal(first.submitted, true)
  assert.deepEqual(
    { correct: second.correct, total: second.total, submitted: second.submitted },
    { correct: first.correct, total: first.total, submitted: true },
  )
})

test('students cannot open the staff dashboard', async () => {
  await assert.rejects(
    () => handler(event('weeklyQuizStaffDashboard', {}, student)),
    /FORBIDDEN/,
  )
})

test('a Student holding bank-reviewers cannot list quiz keys', async () => {
  await assert.rejects(
    () =>
      handler(
        event('listWeeklyQuizQuestions', { week: 7 }, {
          ...student,
          groups: ['bank-reviewers'],
          claims: { 'custom:userType': 'Student' },
        }),
      ),
    /FORBIDDEN/,
  )
})
