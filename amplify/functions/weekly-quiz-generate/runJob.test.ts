import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { memoryWeeklyQuizStore } from '../shared/weeklyQuizStore/memoryStore.ts'
import { memoryGenerateModel, resetMemoryGenerateModel } from './memoryModel.ts'
import { runGenerationJob } from './runJob.ts'

process.env.WEEKLY_QUIZ_STORE = 'memory'

beforeEach(() => {
  memoryWeeklyQuizStore.reset()
  resetMemoryGenerateModel()
  memoryWeeklyQuizStore.jobs.set('job-1', {
    id: 'job-1',
    cohortId: 'foxtrot',
    week: 7,
    status: 'queued',
    daysJson: '[]',
    tokenUse: 0,
    createdAt: '2026-12-29T00:00:00.000Z',
    updatedAt: '2026-12-29T00:00:00.000Z',
  })
})

function seedDay(day: string, file: string, text: string) {
  memoryWeeklyQuizStore.curriculumFiles.set(`foxtrot/7/${day}/${file}`, text)
}

const PLAN_LESSON = 'Force-new attributes replace a resource.'
const PLAN_FILE = 'Day1-TF_Intro/lessons/plan.md'

/** A draft that passes every check against PLAN_LESSON. */
function draft(overrides: Record<string, unknown> = {}) {
  return {
    prompt: 'A plan wants to replace a subnet. What is the first check?',
    options: [
      { id: 'opt-1', text: 'The lock table' },
      { id: 'opt-2', text: 'Force-new attributes' },
      { id: 'opt-3', text: 'The region label' },
      { id: 'opt-4', text: 'The provider pin' },
    ],
    correctOptionId: 'opt-2',
    explanations: {
      'opt-1': 'Locks stop concurrent applies.',
      'opt-2': 'Force-new attributes replace resources.',
      'opt-3': 'The region stays unless changed.',
      'opt-4': 'A pin change does not replace by itself.',
    },
    topic: 'plan',
    kind: 'applied',
    sourceFile: PLAN_FILE,
    sourceQuote: PLAN_LESSON,
    ...overrides,
  }
}

type Model = (prompt: string, system?: string) => Promise<{ text: string; tokens: number }>

/** The memory model with the reply for one task replaced. */
function withReply(task: string, reply: (prompt: string) => unknown, seen: string[] = []): Model {
  return async (prompt, system) => {
    if (!prompt.includes(`TASK: ${task}`)) return memoryGenerateModel(prompt, system)
    seen.push(prompt)
    return { text: JSON.stringify(reply(prompt)), tokens: 5 }
  }
}

function objectivesIn(writePrompt: string): Array<{ text: string; sourceFile: string }> {
  const body = writePrompt.split('\nObjectives:\n')[1]?.split('\n\nLesson:')[0] ?? '[]'
  return JSON.parse(body) as Array<{ text: string; sourceFile: string }>
}

function dayStatus(jobId: string, day: string) {
  const rows = JSON.parse(memoryWeeklyQuizStore.jobs.get(jobId)?.daysJson ?? '[]') as Array<{
    day: string
    status: string
    error?: string
    dropped?: Record<string, number>
    skippedObjectives?: number
  }>
  return rows.find((row) => row.day === day)
}

function savedQuestions() {
  return [...memoryWeeklyQuizStore.questions.values()]
}

test('generation covers every day and skips a finished day on retry', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', 'Force-new attributes replace a resource.')
  seedDay('Day2-Import_and_Data_Source', 'lessons/import.md', 'terraform import writes state.')
  seedDay('Day3-TF_Transcribe', 'lessons/vars.md', 'Input variables keep secrets out of code.')
  seedDay('Day4AM-Transcribe_Lambdas', 'lessons/lambda.md', 'A Lambda permission needs a source ARN.')
  seedDay('Day4PM-Static_Host_Transcribe', 'lessons/s3.md', 'S3 website hosting needs a public policy.')

  let calls = 0
  await runGenerationJob(
    { jobId: 'job-1', week: 7, cohortId: 'foxtrot' },
    async (prompt, system) => {
      calls += 1
      assert.match(system ?? '', /fenced lesson/)
      return memoryGenerateModel(prompt, system)
    },
  )

  const job = memoryWeeklyQuizStore.jobs.get('job-1')
  assert.equal(job?.status, 'ready')
  const drafts = [...memoryWeeklyQuizStore.questions.values()].filter(
    (question) => question.status !== 'rejected',
  )
  assert.ok(drafts.length >= 12)
  for (const day of [
    'Day1-TF_Intro',
    'Day2-Import_and_Data_Source',
    'Day3-TF_Transcribe',
    'Day4AM-Transcribe_Lambdas',
    'Day4PM-Static_Host_Transcribe',
  ]) {
    assert.ok(drafts.some((question) => question.day === day), day)
  }

  const beforeRetry = calls
  const day1Count = drafts.filter((question) => question.day === 'Day1-TF_Intro').length
  memoryWeeklyQuizStore.jobs.set('job-2', {
    ...job!,
    id: 'job-2',
    status: 'queued',
  })
  await runGenerationJob(
    { jobId: 'job-2', week: 7, cohortId: 'foxtrot', retryDay: 'Day1-TF_Intro' },
    async (prompt, system) => {
      calls += 1
      assert.match(system ?? '', /fenced lesson/)
      return memoryGenerateModel(prompt, system)
    },
  )
  assert.equal(calls, beforeRetry)
  assert.equal(memoryWeeklyQuizStore.jobs.get('job-2')?.status, 'ready')
  assert.equal(
    [...memoryWeeklyQuizStore.questions.values()].filter(
      (question) => question.day === 'Day1-TF_Intro' && question.status !== 'rejected',
    ).length,
    day1Count,
  )
})

test('an empty day fails the week', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', 'Force-new attributes replace a resource.')
  seedDay('Day2-Import_and_Data_Source', 'lessons/import.md', '   ')
  await runGenerationJob(
    { jobId: 'job-1', week: 7, cohortId: 'foxtrot' },
    memoryGenerateModel,
  )
  const job = memoryWeeklyQuizStore.jobs.get('job-1')
  assert.equal(job?.status, 'failed')
})

test('empty extract does not invent questions', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', 'Force-new attributes replace a resource.')
  await runGenerationJob({ jobId: 'job-1', week: 7, cohortId: 'foxtrot' }, async (prompt) => {
    if (prompt.includes('TASK: extract-objectives')) {
      return { text: JSON.stringify({ objectives: [] }), tokens: 3 }
    }
    return memoryGenerateModel(prompt)
  })
  const job = memoryWeeklyQuizStore.jobs.get('job-1')
  assert.equal(job?.status, 'failed')
  assert.equal(memoryWeeklyQuizStore.questions.size, 0)
  assert.match(job?.daysJson ?? '', /no applied objectives were extracted/)
})

test('a failed regenerate leaves the original draft in place', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', 'Force-new attributes replace a resource.')
  await runGenerationJob({ jobId: 'job-1', week: 7, cohortId: 'foxtrot' }, memoryGenerateModel)
  const original = [...memoryWeeklyQuizStore.questions.values()].find(
    (question) => question.status === 'draft',
  )
  assert.ok(original)
  memoryWeeklyQuizStore.jobs.set('job-2', {
    id: 'job-2',
    cohortId: 'foxtrot',
    week: 7,
    status: 'queued',
    daysJson: '[]',
    tokenUse: 0,
    createdAt: '2026-12-29T00:00:00.000Z',
    updatedAt: '2026-12-29T00:00:00.000Z',
  })
  await runGenerationJob(
    { jobId: 'job-2', week: 7, cohortId: 'foxtrot', regenerateQuestionId: original.id },
    async (prompt) => {
      if (prompt.includes('TASK: extract-objectives')) {
        return { text: JSON.stringify({ objectives: [] }), tokens: 3 }
      }
      return memoryGenerateModel(prompt)
    },
  )
  assert.equal(memoryWeeklyQuizStore.questions.get(original.id)?.status, 'draft')
  assert.equal(memoryWeeklyQuizStore.jobs.get('job-2')?.status, 'failed')
})

test('invalid drafts are counted instead of silently dropped', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', 'Force-new attributes replace a resource.')
  await runGenerationJob({ jobId: 'job-1', week: 7, cohortId: 'foxtrot' }, async (prompt) => {
    if (prompt.includes('TASK: write-questions')) {
      return {
        text: JSON.stringify({
          questions: [
            {
              prompt: 'Given the provided Terraform configuration, what happens next?',
              options: [
                { id: 'opt-1', text: 'It fails' },
                { id: 'opt-2', text: 'It succeeds' },
                { id: 'opt-3', text: 'It waits' },
                { id: 'opt-4', text: 'It retries' },
              ],
              correctOptionId: 'opt-2',
              explanations: {
                'opt-1': 'Wrong.',
                'opt-2': 'Right.',
                'opt-3': 'Wrong.',
                'opt-4': 'Wrong.',
              },
              topic: 'plan',
              kind: 'applied',
              sourceFile: 'Day1-TF_Intro/lessons/plan.md',
            },
          ],
        }),
        tokens: 5,
      }
    }
    return memoryGenerateModel(prompt)
  })
  const job = memoryWeeklyQuizStore.jobs.get('job-1')
  assert.equal(job?.status, 'failed')
  assert.match(job?.daysJson ?? '', /drafts failed validation/)
  assert.deepEqual(dayStatus('job-1', 'Day1-TF_Intro')?.dropped, {
    'stem refers to missing lesson material': 1,
  })
})

test('a day with a lesson offers the writer no README objectives', async () => {
  seedDay('Day1-TF_Intro', 'README.md', 'Learners will use resource blocks to create infrastructure.')
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  const writePrompts: string[] = []
  await runGenerationJob({ jobId: 'job-1', week: 7, cohortId: 'foxtrot' }, async (prompt, system) => {
    if (prompt.includes('TASK: write-questions')) writePrompts.push(prompt)
    return memoryGenerateModel(prompt, system)
  })
  assert.equal(writePrompts.length, 1)
  const offered = objectivesIn(writePrompts[0])
  assert.equal(offered.length, 20)
  assert.equal(
    offered.every((row) => row.sourceFile === PLAN_FILE),
    true,
  )
  assert.equal(writePrompts[0].includes('<<<LESSON file="Day1-TF_Intro/README.md">>>'), false)
})

test('an objective is tied to the file it was read from, not the file the model names', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  const writePrompts: string[] = []
  await runGenerationJob({ jobId: 'job-1', week: 7, cohortId: 'foxtrot' }, async (prompt, system) => {
    if (prompt.includes('TASK: write-questions')) writePrompts.push(prompt)
    if (prompt.includes('TASK: extract-objectives')) {
      return {
        text: JSON.stringify({
          objectives: [
            {
              text: 'Check force-new attributes before a replacement.',
              evidence: PLAN_LESSON,
              kind: 'applied',
              sourceFile: 'Day9-Other/lessons/elsewhere.md',
            },
          ],
        }),
        tokens: 3,
      }
    }
    return memoryGenerateModel(prompt, system)
  })
  assert.equal(objectivesIn(writePrompts[0])[0].sourceFile, PLAN_FILE)
})

test('an objective whose evidence is not in the lesson is not offered to the writer', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  const writePrompts: string[] = []
  await runGenerationJob({ jobId: 'job-1', week: 7, cohortId: 'foxtrot' }, async (prompt, system) => {
    if (prompt.includes('TASK: write-questions')) writePrompts.push(prompt)
    if (prompt.includes('TASK: extract-objectives')) {
      return {
        text: JSON.stringify({
          objectives: [
            { text: 'Check force-new attributes.', evidence: PLAN_LESSON, kind: 'applied' },
            {
              text: 'Explain how data sources fetch cloud data.',
              evidence: 'Data sources allow you to fetch data from your cloud provider.',
              kind: 'applied',
            },
          ],
        }),
        tokens: 3,
      }
    }
    return memoryGenerateModel(prompt, system)
  })
  assert.deepEqual(
    objectivesIn(writePrompts[0]).map((row) => row.text),
    ['Check force-new attributes.'],
  )
  assert.equal(dayStatus('job-1', 'Day1-TF_Intro')?.skippedObjectives, 1)
})

test('a kept draft stores the quote that was found in its source file', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  await runGenerationJob(
    { jobId: 'job-1', week: 7, cohortId: 'foxtrot' },
    withReply('write-questions', () => ({ questions: [draft()] })),
  )
  const saved = savedQuestions()
  assert.equal(saved.length, 1)
  assert.equal(saved[0].sourceFile, PLAN_FILE)
  assert.equal(saved[0].sourceQuote, PLAN_LESSON)
})

test('the quote saved is the lesson passage as the file has it', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', `${PLAN_LESSON}\nRead the plan before you apply.`)
  await runGenerationJob(
    { jobId: 'job-1', week: 7, cohortId: 'foxtrot' },
    withReply('write-questions', () => ({
      questions: [draft({ sourceQuote: 'force-new   attributes replace a RESOURCE' })],
    })),
  )
  assert.equal(savedQuestions()[0]?.sourceQuote, PLAN_LESSON)
})

test('a draft whose quote is not in the cited file is dropped', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  await runGenerationJob(
    { jobId: 'job-1', week: 7, cohortId: 'foxtrot' },
    withReply('write-questions', () => ({
      questions: [
        draft(),
        draft({
          prompt: 'A plan wants to replace a bucket. What is the first check?',
          sourceQuote: 'Terraform always replaces a resource when any argument changes.',
        }),
        draft({ prompt: 'A plan wants to replace a role. What is the first check?', sourceQuote: '' }),
      ],
    })),
  )
  assert.equal(savedQuestions().length, 1)
  assert.deepEqual(dayStatus('job-1', 'Day1-TF_Intro')?.dropped, {
    'source quote is not in the source file': 2,
  })
})

test('a draft that cites a file the writer was not shown is dropped, not re-attributed', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  await runGenerationJob(
    { jobId: 'job-1', week: 7, cohortId: 'foxtrot' },
    withReply('write-questions', () => ({
      questions: [draft({ sourceFile: 'Day1-TF_Intro/lessons/made-up.md' })],
    })),
  )
  assert.equal(savedQuestions().length, 0)
  assert.deepEqual(dayStatus('job-1', 'Day1-TF_Intro')?.dropped, {
    'source file is not in the lesson': 1,
  })
})

test('a draft whose correct answer stands out by length is dropped', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  await runGenerationJob(
    { jobId: 'job-1', week: 7, cohortId: 'foxtrot' },
    withReply('write-questions', () => ({
      questions: [
        draft({
          options: [
            { id: 'opt-1', text: 'The lock table' },
            { id: 'opt-2', text: 'Force-new attributes, because changing one replaces the resource' },
            { id: 'opt-3', text: 'The region label' },
            { id: 'opt-4', text: 'The provider pin' },
          ],
        }),
      ],
    })),
  )
  assert.equal(savedQuestions().length, 0)
  assert.deepEqual(dayStatus('job-1', 'Day1-TF_Intro')?.dropped, {
    'correct answer is clearly longer than the other options': 1,
  })
})

test('the answer check is blind and a draft it disagrees with is dropped', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  const checkPrompts: string[] = []
  const systems: string[] = []
  await runGenerationJob({ jobId: 'job-1', week: 7, cohortId: 'foxtrot' }, async (prompt, system) => {
    if (prompt.includes('TASK: write-questions')) {
      return {
        text: JSON.stringify({
          questions: [
            draft(),
            draft({ prompt: 'A plan wants to replace a bucket. What is the first check?' }),
          ],
        }),
        tokens: 5,
      }
    }
    if (prompt.includes('TASK: check-answers')) {
      checkPrompts.push(prompt)
      systems.push(system ?? '')
      const shown = JSON.parse(
        prompt.split('\nQuestions:\n')[1].split('\n\nLesson:')[0],
      ) as Array<{ id: string; options: Array<{ label: string; text: string }> }>
      const label = (index: number, text: string) =>
        shown[index].options.find((option) => option.text === text)?.label
      return {
        text: JSON.stringify({
          results: [
            { id: 'q1', answer: label(0, 'Force-new attributes'), alsoCorrect: [] },
            { id: 'q2', answer: label(1, 'The lock table'), alsoCorrect: [] },
          ],
        }),
        tokens: 4,
      }
    }
    return memoryGenerateModel(prompt, system)
  })
  assert.equal(checkPrompts.length, 1)
  assert.equal(checkPrompts[0].includes('correctOptionId'), false)
  assert.equal(checkPrompts[0].includes('opt-2'), false)
  assert.equal(checkPrompts[0].includes('Locks stop concurrent applies.'), false)
  assert.match(checkPrompts[0], /<<<LESSON file="Day1-TF_Intro\/lessons\/plan\.md">>>/)
  assert.match(systems[0], /not told which option/)
  const saved = savedQuestions()
  assert.equal(saved.length, 1)
  assert.match(saved[0].prompt, /subnet/)
  assert.deepEqual(dayStatus('job-1', 'Day1-TF_Intro')?.dropped, { 'answer check disagrees': 1 })
})

test('no draft is saved when the answer check cannot run', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  await runGenerationJob({ jobId: 'job-1', week: 7, cohortId: 'foxtrot' }, async (prompt, system) => {
    if (prompt.includes('TASK: write-questions')) {
      return { text: JSON.stringify({ questions: [draft()] }), tokens: 5 }
    }
    if (prompt.includes('TASK: check-answers')) throw new Error('throttled')
    return memoryGenerateModel(prompt, system)
  })
  assert.equal(savedQuestions().length, 0)
  assert.equal(memoryWeeklyQuizStore.jobs.get('job-1')?.status, 'failed')
  assert.deepEqual(dayStatus('job-1', 'Day1-TF_Intro')?.dropped, { 'answer check did not run': 1 })
})

test('the writer is asked for twice the drafts a day still needs and the day keeps its share', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  seedDay('Day2-Import_and_Data_Source', 'lessons/import.md', 'terraform import writes state.')
  seedDay('Day3-TF_Transcribe', 'lessons/vars.md', 'Input variables keep secrets out of code.')
  seedDay('Day4AM-Transcribe_Lambdas', 'lessons/lambda.md', 'A Lambda permission needs a source ARN.')
  seedDay('Day4PM-Static_Host_Transcribe', 'lessons/s3.md', 'S3 website hosting needs a public policy.')
  const counts: number[] = []
  await runGenerationJob({ jobId: 'job-1', week: 7, cohortId: 'foxtrot' }, async (prompt, system) => {
    if (prompt.includes('TASK: write-questions')) {
      counts.push(Number(prompt.match(/COUNT: (\d+)/)?.[1]))
    }
    return memoryGenerateModel(prompt, system)
  })
  assert.deepEqual(counts, [8, 8, 8, 8, 8])
  assert.equal(
    savedQuestions().filter((question) => question.day === 'Day1-TF_Intro').length,
    4,
  )
  assert.equal(savedQuestions().length, 20)
})

/** Three lesson files give the day more objectives than one write round uses. */
function seedLongDay() {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  seedDay('Day1-TF_Intro', 'lessons/state.md', 'The state file maps resources to real objects.')
  seedDay('Day1-TF_Intro', 'lessons/apply.md', 'terraform apply asks before it changes anything.')
}

/** Agrees with the marked answer for the first `passing` drafts of the first check, then for all. */
function stingyFirstCheck(passing: number, writes: string[]): Model {
  let checks = 0
  return async (prompt, system) => {
    if (prompt.includes('TASK: write-questions')) writes.push(prompt)
    if (!prompt.includes('TASK: check-answers')) return memoryGenerateModel(prompt, system)
    checks += 1
    const reply = await memoryGenerateModel(prompt, system)
    if (checks > 1) return reply
    const parsed = JSON.parse(reply.text) as { results: Array<{ id: string; answer: string | null }> }
    return {
      text: JSON.stringify({
        results: parsed.results.map((row, index) => (index < passing ? row : { ...row, answer: null })),
      }),
      tokens: reply.tokens,
    }
  }
}

test('a day left short by the checks gets another write round', async () => {
  seedLongDay()
  const writes: string[] = []
  await runGenerationJob(
    { jobId: 'job-1', week: 7, cohortId: 'foxtrot' },
    stingyFirstCheck(5, writes),
  )
  assert.equal(writes.length, 2)
  assert.equal(savedQuestions().filter((question) => question.status !== 'rejected').length, 20)
  assert.equal(memoryWeeklyQuizStore.jobs.get('job-1')?.status, 'ready')
})

test('a day whose first two rounds kept nothing still gets one more', async () => {
  seedLongDay()
  seedDay('Day1-TF_Intro', 'lessons/import.md', 'terraform import writes state for a resource.')
  seedDay('Day1-TF_Intro', 'lessons/vars.md', 'Input variables keep secrets out of code.')
  let writes = 0
  let checks = 0
  await runGenerationJob({ jobId: 'job-1', week: 7, cohortId: 'foxtrot' }, async (prompt, system) => {
    if (prompt.includes('TASK: write-questions')) writes += 1
    if (!prompt.includes('TASK: check-answers')) return memoryGenerateModel(prompt, system)
    checks += 1
    return checks > 2
      ? memoryGenerateModel(prompt, system)
      : { text: JSON.stringify({ results: [] }), tokens: 2 }
  })
  assert.equal(writes, 3)
  assert.equal(savedQuestions().length, 20)
  assert.equal(memoryWeeklyQuizStore.jobs.get('job-1')?.status, 'ready')
})

test('no further write round starts once the time budget is spent', async () => {
  seedLongDay()
  const writes: string[] = []
  let clock = 0
  const model = stingyFirstCheck(5, writes)
  await runGenerationJob(
    { jobId: 'job-1', week: 7, cohortId: 'foxtrot' },
    async (prompt, system) => {
      if (prompt.includes('TASK: check-answers')) clock = 20 * 60 * 1000
      return model(prompt, system)
    },
    { now: () => clock },
  )
  assert.equal(writes.length, 1)
  assert.equal(savedQuestions().length, 5)
})

test('no model call starts once the time budget is spent, and the days not reached say so', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  seedDay('Day2-Import_and_Data_Source', 'lessons/import.md', 'terraform import writes state.')
  seedDay('Day3-TF_Transcribe', 'lessons/vars.md', 'Input variables keep secrets out of code.')
  let clock = 0
  let lateCalls = 0
  await runGenerationJob(
    { jobId: 'job-1', week: 7, cohortId: 'foxtrot' },
    async (prompt, system) => {
      if (clock > 0) lateCalls += 1
      const reply = await memoryGenerateModel(prompt, system)
      // The budget runs out while the first day's answer check is in flight.
      if (prompt.includes('TASK: check-answers')) clock = 20 * 60 * 1000
      return reply
    },
    { now: () => clock },
  )
  assert.equal(lateCalls, 0)
  assert.equal(dayStatus('job-1', 'Day1-TF_Intro')?.status, 'ready')
  for (const day of ['Day2-Import_and_Data_Source', 'Day3-TF_Transcribe']) {
    assert.equal(dayStatus('job-1', day)?.status, 'failed')
    assert.match(dayStatus('job-1', day)?.error ?? '', /ran out of time/)
  }
  assert.equal(memoryWeeklyQuizStore.jobs.get('job-1')?.status, 'failed')
})

test('drafts written as the time budget runs out are not saved unchecked', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  let clock = 0
  const tasks: string[] = []
  await runGenerationJob(
    { jobId: 'job-1', week: 7, cohortId: 'foxtrot' },
    async (prompt, system) => {
      tasks.push(prompt.match(/TASK: ([a-z-]+)/)?.[1] ?? '')
      if (prompt.includes('TASK: write-questions')) clock = 20 * 60 * 1000
      return memoryGenerateModel(prompt, system)
    },
    { now: () => clock },
  )
  assert.deepEqual(tasks, ['extract-objectives', 'write-questions'])
  assert.equal(savedQuestions().length, 0)
  assert.deepEqual(Object.keys(dayStatus('job-1', 'Day1-TF_Intro')?.dropped ?? {}), [
    'answer check did not run',
  ])
})

test('a reply that is not JSON is not asked for again once the time budget is spent', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  let clock = 0
  let writes = 0
  await runGenerationJob(
    { jobId: 'job-1', week: 7, cohortId: 'foxtrot' },
    async (prompt, system) => {
      if (!prompt.includes('TASK: write-questions')) return memoryGenerateModel(prompt, system)
      writes += 1
      clock = 20 * 60 * 1000
      return { text: 'not json', tokens: 5 }
    },
    { now: () => clock },
  )
  assert.equal(writes, 1)
})

test('lesson chunks not reached in time are left unread, and the day says so', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  seedDay('Day1-TF_Intro', 'lessons/state.md', 'Remote state is locked during an apply.')
  let clock = 0
  const tasks: string[] = []
  await runGenerationJob(
    { jobId: 'job-1', week: 7, cohortId: 'foxtrot' },
    async (prompt, system) => {
      tasks.push(prompt.match(/TASK: ([a-z-]+)/)?.[1] ?? '')
      clock = 20 * 60 * 1000
      return memoryGenerateModel(prompt, system)
    },
    { now: () => clock },
  )
  assert.deepEqual(tasks, ['extract-objectives'])
  assert.equal(dayStatus('job-1', 'Day1-TF_Intro')?.status, 'failed')
  assert.match(dayStatus('job-1', 'Day1-TF_Intro')?.error ?? '', /ran out of time/)
})

test('a regenerate writes nothing once the time budget is spent', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  await runGenerationJob({ jobId: 'job-1', week: 7, cohortId: 'foxtrot' }, memoryGenerateModel)
  const original = savedQuestions().find((question) => question.status === 'draft')
  assert.ok(original)
  memoryWeeklyQuizStore.jobs.set('job-2', {
    id: 'job-2',
    cohortId: 'foxtrot',
    week: 7,
    status: 'queued',
    daysJson: '[]',
    tokenUse: 0,
    createdAt: '2026-12-29T00:00:00.000Z',
    updatedAt: '2026-12-29T00:00:00.000Z',
  })
  let clock = 0
  const tasks: string[] = []
  await runGenerationJob(
    { jobId: 'job-2', week: 7, cohortId: 'foxtrot', regenerateQuestionId: original.id },
    async (prompt, system) => {
      tasks.push(prompt.match(/TASK: ([a-z-]+)/)?.[1] ?? '')
      clock = 20 * 60 * 1000
      return memoryGenerateModel(prompt, system)
    },
    { now: () => clock },
  )
  assert.deepEqual(tasks, ['extract-objectives'])
  assert.equal(memoryWeeklyQuizStore.jobs.get('job-2')?.status, 'failed')
  assert.equal(memoryWeeklyQuizStore.questions.get(original.id)?.status, 'draft')
})

test('a regenerated question is checked the same way and carries its quote', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  await runGenerationJob({ jobId: 'job-1', week: 7, cohortId: 'foxtrot' }, memoryGenerateModel)
  const original = savedQuestions().find((question) => question.status === 'draft')
  assert.ok(original)
  memoryWeeklyQuizStore.jobs.set('job-2', {
    id: 'job-2',
    cohortId: 'foxtrot',
    week: 7,
    status: 'queued',
    daysJson: '[]',
    tokenUse: 0,
    createdAt: '2026-12-29T00:00:00.000Z',
    updatedAt: '2026-12-29T00:00:00.000Z',
  })
  const tasks: string[] = []
  await runGenerationJob(
    { jobId: 'job-2', week: 7, cohortId: 'foxtrot', regenerateQuestionId: original.id },
    async (prompt, system) => {
      tasks.push(prompt.match(/TASK: ([a-z-]+)/)?.[1] ?? '')
      return memoryGenerateModel(prompt, system)
    },
  )
  assert.deepEqual(tasks, ['extract-objectives', 'write-questions', 'check-answers'])
  assert.equal(memoryWeeklyQuizStore.jobs.get('job-2')?.status, 'ready')
  assert.equal(memoryWeeklyQuizStore.questions.get(original.id)?.status, 'rejected')
  const replacement = savedQuestions().find((question) => question.jobId === 'job-2')
  assert.equal(replacement?.status, 'draft')
  assert.equal(replacement?.sourceQuote, PLAN_LESSON)
})

test('a regenerate the answer check disagrees with leaves the original draft in place', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  await runGenerationJob({ jobId: 'job-1', week: 7, cohortId: 'foxtrot' }, memoryGenerateModel)
  const original = savedQuestions().find((question) => question.status === 'draft')
  assert.ok(original)
  const before = savedQuestions().length
  memoryWeeklyQuizStore.jobs.set('job-2', {
    id: 'job-2',
    cohortId: 'foxtrot',
    week: 7,
    status: 'queued',
    daysJson: '[]',
    tokenUse: 0,
    createdAt: '2026-12-29T00:00:00.000Z',
    updatedAt: '2026-12-29T00:00:00.000Z',
  })
  await runGenerationJob(
    { jobId: 'job-2', week: 7, cohortId: 'foxtrot', regenerateQuestionId: original.id },
    withReply('check-answers', () => ({ results: [] })),
  )
  assert.equal(savedQuestions().length, before)
  assert.equal(memoryWeeklyQuizStore.questions.get(original.id)?.status, 'draft')
  assert.equal(memoryWeeklyQuizStore.jobs.get('job-2')?.status, 'failed')
})

test('regenerating a question leaves a question staff approved alone', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  await runGenerationJob({ jobId: 'job-1', week: 7, cohortId: 'foxtrot' }, memoryGenerateModel)
  const [approved, original] = savedQuestions()
  assert.ok(approved && original)
  // Staff approved a question the rules count as simple recall.
  memoryWeeklyQuizStore.questions.set(approved.id, {
    ...approved,
    status: 'approved',
    flags: ['simple-recall'],
  })
  memoryWeeklyQuizStore.jobs.set('job-2', {
    id: 'job-2',
    cohortId: 'foxtrot',
    week: 7,
    status: 'queued',
    daysJson: '[]',
    tokenUse: 0,
    createdAt: '2026-12-29T00:00:00.000Z',
    updatedAt: '2026-12-29T00:00:00.000Z',
  })
  await runGenerationJob(
    { jobId: 'job-2', week: 7, cohortId: 'foxtrot', regenerateQuestionId: original.id },
    memoryGenerateModel,
  )
  assert.equal(memoryWeeklyQuizStore.jobs.get('job-2')?.status, 'ready')
  assert.equal(memoryWeeklyQuizStore.questions.get(approved.id)?.status, 'approved')
})

/** Everything written to stdout and stderr while `run` is in flight. */
async function outputDuring(run: () => Promise<void>): Promise<string> {
  const chunks: string[] = []
  const restore = [process.stdout, process.stderr].map((stream) => {
    const write = stream.write
    stream.write = ((chunk: unknown) => {
      chunks.push(String(chunk))
      return true
    }) as typeof stream.write
    return () => {
      stream.write = write
    }
  })
  try {
    await run()
  } finally {
    for (const undo of restore) undo()
  }
  return chunks.join('')
}

test('a reply that is not JSON is logged without any of its text', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  const logs = await outputDuring(() =>
    runGenerationJob({ jobId: 'job-1', week: 7, cohortId: 'foxtrot' }, async (prompt, system) => {
      if (prompt.includes('TASK: write-questions')) {
        return { text: '{"questions":[{"prompt": ZQX}]}', tokens: 5 }
      }
      return memoryGenerateModel(prompt, system)
    }),
  )
  assert.match(logs, /weekly-quiz-generate-error/)
  assert.equal(logs.includes('ZQX'), false)
})

test('a dropped draft is reported to the caller with its reason', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  const drops: Array<{ day: string; reason: string; draft: unknown }> = []
  const bad = draft({ sourceQuote: 'Terraform always replaces a resource when any argument changes.' })
  await runGenerationJob(
    { jobId: 'job-1', week: 7, cohortId: 'foxtrot' },
    withReply('write-questions', () => ({ questions: [bad] })),
    { onDrop: (drop) => drops.push(drop) },
  )
  assert.deepEqual(drops, [
    { day: 'Day1-TF_Intro', reason: 'source quote is not in the source file', draft: bad },
  ])
})

test('no grounding pass runs and every model call names its task', async () => {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  const tasks = new Set<string>()
  await runGenerationJob({ jobId: 'job-1', week: 7, cohortId: 'foxtrot' }, async (prompt, system) => {
    tasks.add(prompt.match(/TASK: ([a-z-]+)/)?.[1] ?? 'none')
    return memoryGenerateModel(prompt, system)
  })
  assert.deepEqual([...tasks].sort(), ['check-answers', 'extract-objectives', 'write-questions'])
})

async function regenerateSetup() {
  seedDay('Day1-TF_Intro', 'lessons/plan.md', PLAN_LESSON)
  await runGenerationJob({ jobId: 'job-1', week: 7, cohortId: 'foxtrot' }, memoryGenerateModel)
  const [original, other] = savedQuestions().filter((question) => question.status === 'draft')
  assert.ok(original && other)
  memoryWeeklyQuizStore.jobs.set('job-2', {
    ...memoryWeeklyQuizStore.jobs.get('job-1')!,
    id: 'job-2',
    status: 'queued',
  })
  return {
    original,
    other,
    event: { jobId: 'job-2', week: 7, cohortId: 'foxtrot', regenerateQuestionId: original.id },
  }
}

test('a draft approved while its replacement is written stays approved', async () => {
  const { original, event } = await regenerateSetup()
  await runGenerationJob(event, async (prompt, system) => {
    memoryWeeklyQuizStore.questions.set(original.id, { ...original, status: 'approved' })
    return memoryGenerateModel(prompt, system)
  })
  assert.equal(memoryWeeklyQuizStore.questions.get(original.id)?.status, 'approved')
  assert.equal(savedQuestions().find((row) => row.jobId === 'job-2')?.status, 'rejected')
  assert.equal(memoryWeeklyQuizStore.jobs.get('job-2')?.status, 'failed')
})

test('a replacement that duplicates another draft is the one dropped', async () => {
  const { original, other, event } = await regenerateSetup()
  // List the other draft last so list order cannot decide the outcome.
  await runGenerationJob(event, async (prompt, system) => {
    const reply = await memoryGenerateModel(prompt, system)
    if (prompt.includes('TASK: write-questions')) {
      const written = JSON.parse(reply.text) as { questions: Array<{ prompt: string }> }
      memoryWeeklyQuizStore.questions.delete(other.id)
      memoryWeeklyQuizStore.questions.set(other.id, { ...other, prompt: written.questions[0].prompt })
    }
    return reply
  })
  assert.equal(memoryWeeklyQuizStore.questions.get(other.id)?.status, 'draft')
  assert.equal(memoryWeeklyQuizStore.questions.get(original.id)?.status, 'draft')
  assert.equal(memoryWeeklyQuizStore.jobs.get('job-2')?.status, 'failed')
})

test('regeneration ignores a question another job saved meanwhile', async () => {
  const { original, other, event } = await regenerateSetup()
  await runGenerationJob(event, async (prompt, system) => {
    if (prompt.includes('TASK: check-answers')) {
      memoryWeeklyQuizStore.questions.set('foreign', {
        ...other,
        id: 'foreign',
        jobId: 'job-other',
        prompt: 'Which unrelated storage choice keeps audit logs for seven years?',
      })
    }
    return memoryGenerateModel(prompt, system)
  })
  assert.equal(memoryWeeklyQuizStore.questions.get('foreign')?.status, 'draft')
  assert.equal(memoryWeeklyQuizStore.questions.get(original.id)?.status, 'rejected')
  assert.equal(memoryWeeklyQuizStore.jobs.get('job-2')?.status, 'ready')
})
