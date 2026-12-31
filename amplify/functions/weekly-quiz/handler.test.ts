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

test('the source quote reaches staff at review and students only after they submit', async () => {
  const lesson = 'Terraform plan output can show a replacement when a force-new attribute changes.'
  await handler(event('startWeeklyQuizGeneration', { week: 7 }, staff))
  const drafts = (await handler(
    event('listWeeklyQuizQuestions', { week: 7 }, staff),
  )) as Array<{ id: string; sourceQuote?: string }>
  assert.equal(drafts[0]?.sourceQuote, lesson)
  for (const draft of drafts.slice(0, 12)) {
    await handler(event('reviewWeeklyQuizQuestion', { questionId: draft.id, action: 'approve' }, staff))
  }
  for (const draft of drafts.slice(12)) {
    await handler(event('reviewWeeklyQuizQuestion', { questionId: draft.id, action: 'reject' }, staff))
  }
  const released = (await handler(event('releaseWeeklyQuiz', { week: 7 }, staff))) as { id: string }
  const started = (await handler(
    event('startWeeklyQuizAttempt', { releaseId: released.id }, student),
  )) as { questions: Array<{ sourceQuote?: string }> }
  assert.equal(started.questions.length, 12)
  assert.equal(
    started.questions.some((question) => 'sourceQuote' in question),
    false,
  )
  const submitted = (await handler(
    event('submitWeeklyQuizAttempt', { releaseId: released.id }, student),
  )) as { questions: Array<{ sourceQuote?: string }> }
  assert.equal(
    submitted.questions.every((question) => question.sourceQuote === lesson),
    true,
  )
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

test('staff can edit and regenerate a draft', async () => {
  await handler(event('startWeeklyQuizGeneration', { week: 7 }, staff))
  const drafts = (await handler(
    event('listWeeklyQuizQuestions', { week: 7 }, staff),
  )) as Array<{
    id: string
    prompt: string
    options: Array<{ id: string; text: string }>
    correctOptionId: string
    explanations: Record<string, string>
    status: string
  }>
  const draft = drafts.find((row) => row.status === 'draft')
  assert.ok(draft)
  const edited = (await handler(
    event(
      'reviewWeeklyQuizQuestion',
      {
        questionId: draft.id,
        action: 'edit',
        editsJson: JSON.stringify({
          prompt: 'A replacement appears in the plan. What should you inspect first?',
          options: draft.options,
          correctOptionId: draft.correctOptionId,
          explanations: draft.explanations,
        }),
      },
      staff,
    ),
  )) as { prompt: string }
  assert.match(edited.prompt, /inspect first/)
  const regen = (await handler(
    event('regenerateWeeklyQuizQuestion', { questionId: draft.id }, staff),
  )) as { status: string }
  assert.equal(regen.status, 'ready')
  const after = (await handler(
    event('listWeeklyQuizQuestions', { week: 7 }, staff),
  )) as Array<{ id: string; status: string }>
  assert.equal(after.find((row) => row.id === draft.id)?.status, 'rejected')
  assert.ok(after.some((row) => row.status === 'draft' && row.id !== draft.id))
})

test('a staff edit is not blocked by wording the generator would drop', async () => {
  await handler(event('startWeeklyQuizGeneration', { week: 7 }, staff))
  const drafts = (await handler(
    event('listWeeklyQuizQuestions', { week: 7 }, staff),
  )) as Array<{
    id: string
    options: Array<{ id: string; text: string }>
    correctOptionId: string
    explanations: Record<string, string>
    status: string
  }>
  const draft = drafts.find((row) => row.status === 'draft')
  assert.ok(draft)
  const edited = (await handler(
    event(
      'reviewWeeklyQuizQuestion',
      {
        questionId: draft.id,
        action: 'edit',
        editsJson: JSON.stringify({
          prompt: 'Given the provided configuration, which change replaces the resource?',
          options: draft.options,
          correctOptionId: draft.correctOptionId,
          explanations: draft.explanations,
        }),
      },
      staff,
    ),
  )) as { prompt: string }
  assert.match(edited.prompt, /provided configuration/)
})

function seedJob(id: string, createdAt: string, updatedAt: string) {
  memoryWeeklyQuizStore.jobs.set(id, {
    id,
    cohortId: 'foxtrot',
    week: 7,
    status: 'running',
    daysJson: '[]',
    tokenUse: 0,
    createdAt,
    updatedAt,
  })
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60 * 1000).toISOString()

test('a run that never finished stops blocking the week after sixteen minutes', async () => {
  seedJob('job-stuck', minutesAgo(17), minutesAgo(17))
  const job = (await handler(
    event('startWeeklyQuizGeneration', { week: 7 }, staff),
  )) as { id: string; status: string }
  assert.notEqual(job.id, 'job-stuck')
  assert.equal(job.status, 'ready')
  assert.equal(memoryWeeklyQuizStore.jobs.get('job-stuck')?.status, 'failed')
  assert.equal(memoryWeeklyQuizStore.jobs.get('job-stuck')?.error, 'Generation timed out.')
})

test('a run still in progress blocks a second start', async () => {
  seedJob('job-live', minutesAgo(1), minutesAgo(1))
  await assert.rejects(
    () => handler(event('startWeeklyQuizGeneration', { week: 7 }, staff)),
    /already running/,
  )
  assert.equal(memoryWeeklyQuizStore.jobs.get('job-live')?.status, 'running')
})

test('a run that never finished does not block regenerating a question', async () => {
  await handler(event('startWeeklyQuizGeneration', { week: 7 }, staff))
  const drafts = (await handler(
    event('listWeeklyQuizQuestions', { week: 7 }, staff),
  )) as Array<{ id: string; status: string }>
  const draft = drafts.find((row) => row.status === 'draft')
  assert.ok(draft)
  // The newest job for the week, last heard from seventeen minutes ago.
  seedJob('job-stuck', new Date(Date.now() + 1000).toISOString(), minutesAgo(17))
  const regen = (await handler(
    event('regenerateWeeklyQuizQuestion', { questionId: draft.id }, staff),
  )) as { status: string }
  assert.equal(regen.status, 'ready')
  assert.equal(memoryWeeklyQuizStore.jobs.get('job-stuck')?.status, 'failed')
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

async function firstDraft() {
  await handler(event('startWeeklyQuizGeneration', { week: 7 }, staff))
  const draft = [...memoryWeeklyQuizStore.questions.values()].find((row) => row.status === 'draft')
  assert.ok(draft)
  return { ...draft }
}

async function editDraft(questionId: string, edits: Record<string, unknown>) {
  return (await handler(
    event(
      'reviewWeeklyQuizQuestion',
      { questionId, action: 'edit', editsJson: JSON.stringify(edits) },
      staff,
    ),
  )) as { flags: string[]; sourceQuote?: string }
}

test('an approved question cannot be regenerated', async () => {
  const draft = await firstDraft()
  await handler(event('reviewWeeklyQuizQuestion', { questionId: draft.id, action: 'approve' }, staff))
  await assert.rejects(
    () => handler(event('regenerateWeeklyQuizQuestion', { questionId: draft.id }, staff)),
    /Only a draft can be regenerated/,
  )
})

test('an edit keeps a recall flag that came from the model', async () => {
  const draft = await firstDraft()
  memoryWeeklyQuizStore.questions.set(draft.id, { ...draft, flags: ['simple-recall'] })
  const edited = await editDraft(draft.id, { prompt: draft.prompt })
  assert.ok(edited.flags.includes('simple-recall'))
  assert.equal(edited.sourceQuote, draft.sourceQuote)
  assert.equal(edited.flags.includes('quote-unverified'), false)
})

test('an edited prompt marks its quote unverified and a changed answer drops it', async () => {
  const draft = await firstDraft()
  const reworded = await editDraft(draft.id, { prompt: `${draft.prompt} Pick the best one.` })
  assert.equal(reworded.sourceQuote, draft.sourceQuote)
  assert.ok(reworded.flags.includes('quote-unverified'))
  const other = draft.options.find((option) => option.id !== draft.correctOptionId)!
  const rekeyed = await editDraft(draft.id, { correctOptionId: other.id })
  assert.equal('sourceQuote' in rekeyed, false)
  assert.equal(rekeyed.flags.includes('quote-unverified'), false)
})
