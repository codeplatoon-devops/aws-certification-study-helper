import assert from 'node:assert/strict'
import { test } from 'node:test'
import { answerVerdicts, blindQuestions } from './answerCheck.ts'

function draft(stem: string) {
  return {
    prompt: stem,
    options: [
      { id: 'opt-1', text: 'The lock table' },
      { id: 'opt-2', text: 'Force-new attributes' },
      { id: 'opt-3', text: 'The region label' },
      { id: 'opt-4', text: 'The provider pin' },
    ],
    correctOptionId: 'opt-2',
    explanations: { 'opt-2': 'Force-new attributes replace resources.' },
  }
}

const drafts = [draft('A plan replaces a subnet. What do you check?'), draft('A plan replaces a bucket. What do you check?')]

/** The letter the checker would see next to an option's text. */
function labelOf(index: number, text: string): string {
  const shown = blindQuestions(drafts)[index]
  return shown.options.find((option) => option.text === text)!.label
}

test('the checker never sees the marked answer or the explanations', () => {
  const shown = blindQuestions(drafts)
  const sent = JSON.stringify(shown)
  assert.equal(sent.includes('correctOptionId'), false)
  assert.equal(sent.includes('opt-'), false)
  assert.equal(sent.includes('replace resources'), false)
  assert.deepEqual(
    shown.map((question) => question.id),
    ['q1', 'q2'],
  )
  assert.deepEqual(
    shown[0].options.map((option) => option.label),
    ['A', 'B', 'C', 'D'],
  )
})

test('the correct option does not sit under the same letter in every question', () => {
  assert.notEqual(labelOf(0, 'Force-new attributes'), labelOf(1, 'Force-new attributes'))
})

test('a draft passes when the checker picks the marked answer and nothing else', () => {
  const verdicts = answerVerdicts(drafts, {
    results: [
      { id: 'q1', answer: labelOf(0, 'Force-new attributes'), alsoCorrect: [] },
      { id: 'q2', answer: labelOf(1, 'Force-new attributes'), alsoCorrect: [] },
    ],
  })
  assert.deepEqual(verdicts, [{ ok: true }, { ok: true }])
})

test('a draft is dropped when the checker picks a different option', () => {
  const verdicts = answerVerdicts(drafts, {
    results: [
      { id: 'q1', answer: labelOf(0, 'The lock table'), alsoCorrect: [] },
      { id: 'q2', answer: labelOf(1, 'Force-new attributes'), alsoCorrect: [] },
    ],
  })
  assert.deepEqual(verdicts, [{ ok: false, reason: 'answer check disagrees' }, { ok: true }])
})

test('a draft is dropped when the checker can defend a second option', () => {
  const verdicts = answerVerdicts(drafts.slice(0, 1), {
    results: [
      {
        id: 'q1',
        answer: labelOf(0, 'Force-new attributes'),
        alsoCorrect: [labelOf(0, 'The provider pin')],
      },
    ],
  })
  assert.deepEqual(verdicts, [{ ok: false, reason: 'answer check found more than one answer' }])
})

test('the chosen answer repeated under alsoCorrect does not count as a second answer', () => {
  const answer = labelOf(0, 'Force-new attributes')
  const verdicts = answerVerdicts(drafts.slice(0, 1), {
    results: [{ id: 'q1', answer, alsoCorrect: [answer] }],
  })
  assert.deepEqual(verdicts, [{ ok: true }])
})

test('a second answer reported in any other form still drops the draft', () => {
  const answer = labelOf(0, 'Force-new attributes')
  const other = labelOf(0, 'The provider pin')
  const offFormat: unknown[] = [
    other,
    `${other}, ${answer}`,
    { [other]: 'also right' },
    [`${other}.`],
    [`Option ${other}`],
    [{ label: other }],
    ['The provider pin'],
  ]
  for (const alsoCorrect of offFormat) {
    assert.deepEqual(
      answerVerdicts(drafts.slice(0, 1), { results: [{ id: 'q1', answer, alsoCorrect }] }),
      [{ ok: false, reason: 'answer check reply was unclear' }],
      JSON.stringify(alsoCorrect),
    )
  }
})

test('a reply that leaves alsoCorrect out counts as no second answer', () => {
  const answer = labelOf(0, 'Force-new attributes')
  assert.deepEqual(answerVerdicts(drafts.slice(0, 1), { results: [{ id: 'q1', answer }] }), [
    { ok: true },
  ])
  assert.deepEqual(
    answerVerdicts(drafts.slice(0, 1), { results: [{ id: 'q1', answer, alsoCorrect: null }] }),
    [{ ok: true }],
  )
})

test('two results for one question drop the draft', () => {
  const verdicts = answerVerdicts(drafts.slice(0, 1), {
    results: [
      { id: 'q1', answer: labelOf(0, 'Force-new attributes'), alsoCorrect: [] },
      { id: 'q1', answer: labelOf(0, 'The lock table'), alsoCorrect: [] },
    ],
  })
  assert.deepEqual(verdicts, [{ ok: false, reason: 'answer check reply was unclear' }])
})

test('a draft is dropped when the checker finds no answer or skips it', () => {
  const verdicts = answerVerdicts(drafts, { results: [{ id: 'q1', answer: null, alsoCorrect: [] }] })
  assert.deepEqual(verdicts, [
    { ok: false, reason: 'answer check found no answer' },
    { ok: false, reason: 'answer check returned no result' },
  ])
})

test('an unreadable reply drops every draft', () => {
  assert.deepEqual(answerVerdicts(drafts.slice(0, 1), 'not an object'), [
    { ok: false, reason: 'answer check returned no result' },
  ])
  assert.deepEqual(answerVerdicts(drafts.slice(0, 1), { results: [{ id: 'q1', answer: 'E' }] }), [
    { ok: false, reason: 'answer check found no answer' },
  ])
})

test('a reply that is a bare list is still read', () => {
  const verdicts = answerVerdicts(drafts.slice(0, 1), [
    { id: 'q1', answer: labelOf(0, 'Force-new attributes'), alsoCorrect: [] },
  ])
  assert.deepEqual(verdicts, [{ ok: true }])
})
