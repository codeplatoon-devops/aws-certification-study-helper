import assert from 'node:assert/strict'
import { test } from 'node:test'
import { classifyCurriculumPath, emptyDayNotice, stripSolutionSections } from './curriculumSelect.ts'
import { parseModelJson, validateDraftQuestion } from './questionRules.ts'
import { isWeeklyQuizStaff, stripAnswersForStudent } from './access.ts'

const valid = {
  prompt: 'A Terraform plan shows a replacement. What should you check first?',
  options: [
    { id: 'opt-1', text: 'The lock table' },
    { id: 'opt-2', text: 'Force-new attributes' },
    { id: 'opt-3', text: 'The AWS region name' },
    { id: 'opt-4', text: 'The provider version pin' },
  ],
  correctOptionId: 'opt-2',
  explanations: {
    'opt-1': 'Locks stop concurrent applies.',
    'opt-2': 'Force-new attributes replace the resource.',
    'opt-3': 'Region stays the same unless changed.',
    'opt-4': 'A pin change does not by itself replace resources.',
  },
  sourceFile: 'Week07/Day1-TF_Intro/lessons/plan.md',
  day: 'day01',
  topic: 'plan',
}

test('a complete draft is accepted', () => {
  const result = validateDraftQuestion(valid)
  assert.equal(result.ok, true)
})

test('all of the above is rejected', () => {
  const result = validateDraftQuestion({
    ...valid,
    options: [
      ...valid.options.slice(0, 3),
      { id: 'opt-4', text: 'All of the above' },
    ],
  })
  assert.equal(result.ok, false)
})

test('model JSON can be fenced', () => {
  const parsed = parseModelJson('```json\n{"questions":[]}\n```') as { questions: unknown[] }
  assert.deepEqual(parsed.questions, [])
})

test('solution files stay out of the quiz corpus', () => {
  const skipped = classifyCurriculumPath('Day1/solutions/answer.md', 'day01')
  assert.equal(skipped.included, false)
  const kept = classifyCurriculumPath('Day1/lessons/intro.md', 'day01')
  assert.equal(kept.included, true)
  assert.equal(classifyCurriculumPath('Day4/labs/week7-solution.md', 'Day4').included, false)
  assert.equal(classifyCurriculumPath('Day1/instructor.md', 'Day1').included, false)
  assert.equal(classifyCurriculumPath('README.md', 'root').included, false)
})

test('a trailing solution section is stripped', () => {
  const stripped = stripSolutionSections('Lab brief\n\n### Solution\nuse the lock table\n')
  assert.equal(stripped.includes('lock table'), false)
  assert.match(stripped, /Lab brief/)
})

test('an empty Day 4 folder is reported', () => {
  assert.equal(emptyDayNotice('day04-pm', []), 'day04-pm has no files')
})

test('a Student holding bank-reviewers cannot staff the quiz', () => {
  assert.equal(
    isWeeklyQuizStaff({
      groups: ['bank-reviewers'],
      claims: { 'custom:userType': 'Student' },
    }),
    false,
  )
  assert.equal(isWeeklyQuizStaff({ groups: ['bank-reviewers'] }), true)
})

test('students never receive the key before submit', () => {
  const stripped = stripAnswersForStudent({
    id: 'q1',
    prompt: 'x',
    correctOptionId: 'opt-1',
    explanations: { 'opt-1': 'because' },
  })
  assert.equal('correctOptionId' in stripped, false)
  assert.equal('explanations' in stripped, false)
})
