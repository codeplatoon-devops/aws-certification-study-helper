import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  correctOptionText,
  expectedIndex,
  formatSelectedOptions,
  indexOfOption,
  isMultiSelectCorrect,
  isObjectiveCorrect,
  quoteGroundedInContext,
  normalizeEvidenceText,
  parseMultiSelectAnswer,
  resolveCorrectIndex,
  resolveTrueFalseIndex,
  scoreAttempt,
  scoreSavedQuestions,
  shouldKeepStoredBankScore,
  splitRubric,
} from './grading.ts'

const VIGNETTE_OPTIONS = [
  'raise the S3 storage class',
  'use an S3 bucket policy',
  'enable S3 Block Public Access',
  'create a new IAM user',
]

test('regression: no wrong option is ever graded correct (article "a" bug)', () => {
  for (let key = 0; key < VIGNETTE_OPTIONS.length; key += 1) {
    for (let pick = 0; pick < VIGNETTE_OPTIONS.length; pick += 1) {
      const q = { id: 'q1', type: 'multiple_choice', options: VIGNETTE_OPTIONS, correctIndex: key }
      assert.equal(
        isObjectiveCorrect(VIGNETTE_OPTIONS[pick], q),
        pick === key,
        `key=${key} pick=${pick}`,
      )
    }
  }
})

test('regression: legacy text-only keys with standalone letters grade strictly', () => {
  const options = ['vitamin B12 deficiency', 'hepatitis C infection', 'a viral infection', 'chronic hypoxia']
  for (const key of options) {
    for (const pick of options) {
      const q = { id: 'q', type: 'multiple_choice', options, correctAnswer: key }
      assert.equal(isObjectiveCorrect(pick, q), pick === key)
    }
  }
})

test('blank answer is incorrect; missing key is ungradable (null)', () => {
  const q = { id: 'q', type: 'multiple_choice', options: VIGNETTE_OPTIONS, correctIndex: 1 }
  assert.equal(isObjectiveCorrect('', q), false)
  assert.equal(isObjectiveCorrect(undefined, q), false)
  const legacyBad = { id: 'q', type: 'multiple_choice', options: VIGNETTE_OPTIONS, correctAnswer: 'Turn on a CDN' }
  assert.equal(isObjectiveCorrect(VIGNETTE_OPTIONS[2], legacyBad), null)
})

test('resolveCorrectIndex: paraphrase is rejected, never mapped to option A', () => {
  const r = resolveCorrectIndex({ correctAnswer: 'Turn on Block Public Access for the bucket' }, VIGNETTE_OPTIONS)
  assert.equal(r.ok, false)
})

test('resolveCorrectIndex: exact text, case/punctuation-insensitive', () => {
  const r = resolveCorrectIndex({ correctAnswer: 'Enable S3 Block Public Access.' }, VIGNETTE_OPTIONS)
  assert.deepEqual(r, { ok: true, index: 2 })
})

test('resolveCorrectIndex: bare letters and lettered echoes', () => {
  assert.deepEqual(resolveCorrectIndex({ correctAnswer: 'C' }, VIGNETTE_OPTIONS), { ok: true, index: 2 })
  assert.deepEqual(resolveCorrectIndex({ correctAnswer: 'Option d' }, VIGNETTE_OPTIONS), { ok: true, index: 3 })
  assert.deepEqual(
    resolveCorrectIndex({ correctAnswer: 'B) use an S3 bucket policy' }, VIGNETTE_OPTIONS),
    { ok: true, index: 1 },
  )
  // Lettered echo whose text belongs to a different option is rejected.
  assert.equal(
    resolveCorrectIndex({ correctAnswer: 'A) use an S3 bucket policy' }, VIGNETTE_OPTIONS).ok,
    false,
  )
  assert.equal(resolveCorrectIndex({ correctAnswer: 'E' }, VIGNETTE_OPTIONS).ok, false)
})

test('resolveCorrectIndex: index and text must agree', () => {
  assert.deepEqual(
    resolveCorrectIndex({ correctAnswer: VIGNETTE_OPTIONS[3], correctIndex: 3 }, VIGNETTE_OPTIONS),
    { ok: true, index: 3 },
  )
  assert.equal(
    resolveCorrectIndex({ correctAnswer: VIGNETTE_OPTIONS[3], correctIndex: 0 }, VIGNETTE_OPTIONS).ok,
    false,
  )
  assert.deepEqual(resolveCorrectIndex({ correctIndex: 1 }, VIGNETTE_OPTIONS), { ok: true, index: 1 })
  assert.equal(resolveCorrectIndex({ correctIndex: 4 }, VIGNETTE_OPTIONS).ok, false)
  assert.equal(resolveCorrectIndex({}, VIGNETTE_OPTIONS).ok, false)
})

test('resolveTrueFalseIndex is strict', () => {
  assert.equal(resolveTrueFalseIndex({ correctAnswer: 'True' }), 0)
  assert.equal(resolveTrueFalseIndex({ correctAnswer: 'false' }), 1)
  assert.equal(resolveTrueFalseIndex({ correctAnswer: true }), 0)
  assert.equal(resolveTrueFalseIndex({ correctIndex: 1 }), 1)
  assert.equal(resolveTrueFalseIndex({ correctAnswer: '' }), -1)
  assert.equal(resolveTrueFalseIndex({ correctAnswer: 'yes' }), -1)
  assert.equal(resolveTrueFalseIndex({ correctAnswer: 'True', correctIndex: 1 }), -1)
})

test('correctOptionText prefers the indexed option', () => {
  assert.equal(
    correctOptionText({ id: 'q', type: 'multiple_choice', options: VIGNETTE_OPTIONS, correctIndex: 2 }),
    VIGNETTE_OPTIONS[2],
  )
})

test('scoreAttempt: equal weighting, ungraded written excluded, ungradable objective excluded', () => {
  const questions = [
    { id: 'm1', type: 'multiple_choice', options: VIGNETTE_OPTIONS, correctIndex: 0 },
    { id: 'm2', type: 'multiple_choice', options: VIGNETTE_OPTIONS, correctIndex: 1 },
    { id: 't1', type: 'true_false', options: ['True', 'False'], correctIndex: 1 },
    { id: 'legacy', type: 'multiple_choice', options: VIGNETTE_OPTIONS, correctAnswer: 'nope' },
    { id: 'w1', type: 'written' },
    { id: 'w2', type: 'written' },
  ]
  const answers = { m1: VIGNETTE_OPTIONS[0], m2: VIGNETTE_OPTIONS[0], t1: 'False', legacy: VIGNETTE_OPTIONS[0], w1: 'x', w2: 'y' }
  const s = scoreAttempt(questions, answers, [{ id: 'w1', score: 50 }, { id: 'w2', score: null }])
  assert.equal(s.objectiveCorrect, 2)
  assert.equal(s.objectiveTotal, 3)
  assert.equal(s.objectiveUngradable, 1)
  assert.equal(s.writtenTotal, 2)
  assert.equal(s.writtenGraded, 1)
  assert.equal(s.writtenAvg, 50)
  assert.equal(s.overall, 62.5) // (200 + 50) / 4
})

test('quoteGroundedInContext requires verbatim words', () => {
  const ctx = normalizeEvidenceText(
    '[src-1] Source: domain-1.md\nAmazon S3 Block Public Access overrides a bucket policy that would otherwise make objects public.',
  )
  assert.equal(quoteGroundedInContext('Amazon S3 Block Public Access overrides a bucket policy', ctx), true)
  assert.equal(quoteGroundedInContext('“amazon S3 Block Public Access — overrides a bucket policy”', ctx), true)
  assert.equal(quoteGroundedInContext('S3 Block Public Access overrides bucket policies', ctx), false)
  assert.equal(quoteGroundedInContext('bucket policy', ctx), false)
  // Must match on word boundaries.
  assert.equal(quoteGroundedInContext('zon S3 Block Public Access overrides a bucket', ctx), false)
})

test('splitRubric splits bullets, numbers, semicolons and sentences', () => {
  assert.deepEqual(splitRubric('- Enable Block Public Access\n- Name the retrieval fee\n- Recheck the bucket policy'), ['Enable Block Public Access', 'Name the retrieval fee', 'Recheck the bucket policy'])
  assert.deepEqual(splitRubric('1) Enable Block Public Access 2) Name the retrieval fee'), ['Enable Block Public Access', 'Name the retrieval fee'])
  assert.deepEqual(splitRubric('Enable Block Public Access; name the retrieval fee'), ['Enable Block Public Access', 'name the retrieval fee'])
  assert.deepEqual(splitRubric('Enables Block Public Access. Names the retrieval fee.'), ['Enables Block Public Access.', 'Names the retrieval fee.'])
})

test('multi-select: set equality only (no partial credit)', () => {
  const options = ['A', 'B', 'C', 'D']
  const q = {
    id: 'm1',
    type: 'multi_select',
    options,
    correctIndexes: [0, 2],
  }
  assert.equal(isMultiSelectCorrect(JSON.stringify(['A', 'C']), q), true)
  assert.equal(isMultiSelectCorrect(JSON.stringify(['C', 'A']), q), true)
  assert.equal(isMultiSelectCorrect('A\nC', q), true)
  assert.equal(isMultiSelectCorrect(JSON.stringify(['A']), q), false)
  assert.equal(isMultiSelectCorrect(JSON.stringify(['A', 'B', 'C']), q), false)
  assert.equal(isMultiSelectCorrect('', q), false)
  assert.deepEqual(parseMultiSelectAnswer('["A","C"]'), ['A', 'C'])
})

test('scoreAttempt grades multi_select with other objective items', () => {
  const questions = [
    {
      id: 's',
      type: 'multiple_choice',
      options: ['x', 'y'],
      correctIndex: 0,
    },
    {
      id: 'm',
      type: 'multi_select',
      options: ['A', 'B', 'C'],
      correctIndexes: [0, 1],
    },
  ]
  const score = scoreAttempt(
    questions,
    { s: 'x', m: JSON.stringify(['A', 'B']) },
    [],
  )
  assert.equal(score.objectiveCorrect, 2)
  assert.equal(score.objectiveTotal, 2)
  assert.equal(score.overall, 100)
})

test('a mixed bank attempt keeps multi-select in the score', () => {
  const questions = [
    { id: 's1', type: 'multiple_choice', stem: 'one', options: ['yes', 'no'], correctIndex: 0 },
    { id: 's2', type: 'multiple_choice', stem: 'two', options: ['yes', 'no'], correctIndex: 0 },
    { id: 's3', type: 'multiple_choice', stem: 'three', options: ['yes', 'no'], correctIndex: 0 },
    {
      id: 'm1',
      type: 'multi_select',
      stem: 'four',
      options: ['A', 'B', 'C'],
      correctIndexes: [0, 1],
    },
    {
      id: 'm2',
      type: 'multi_select',
      stem: 'five',
      options: ['A', 'B', 'C'],
      correctIndexes: [0, 2],
    },
  ]
  const score = scoreSavedQuestions(
    questions,
    {
      s1: 'yes',
      s2: 'yes',
      s3: 'yes',
      m1: JSON.stringify(['A', 'B']),
      m2: JSON.stringify(['A']),
    },
    [],
  )
  assert.equal(score.objectiveCorrect, 4)
  assert.equal(score.objectiveTotal, 5)
  assert.equal(score.overall, 80)
})

test('multi-select key text lists every keyed option', () => {
  assert.equal(
    correctOptionText({
      id: 'h',
      type: 'multi_select',
      options: ['park', 'records', 'weather', 'parking', 'reminders'],
      correctIndexes: [1, 4],
    }),
    'records; reminders',
  )
})

const DESIGN_OPTIONS = [
  'Always use Global Services in your architecture rather than Regional Services.',
  'Treat servers as fixed resources.',
  'Remove single points of failure.',
  'Always choose to pay as you go.',
  'Automate wherever possible.',
]

test('multi-select is correct when the same options are stored in another order', () => {
  const q = {
    id: 'clf:chunked_ccp_questions_02.csv:14',
    type: 'multi_select',
    options: DESIGN_OPTIONS,
    correctIndexes: [4, 2],
  }
  const stored = JSON.stringify([
    'Remove single points of failure.',
    'Automate wherever possible.',
  ])
  assert.equal(isObjectiveCorrect(stored, q), true)
  assert.equal(
    correctOptionText(q),
    'Remove single points of failure.; Automate wherever possible.',
  )
  assert.equal(
    formatSelectedOptions(DESIGN_OPTIONS, stored),
    'Remove single points of failure.; Automate wherever possible.',
  )
})

test('a semicolon-joined results line is still graded as a set', () => {
  const q = {
    id: 'clf:chunked_ccp_questions_02.csv:14',
    type: 'multi_select',
    options: DESIGN_OPTIONS,
    correctIndexes: [2, 4],
  }
  assert.equal(
    isObjectiveCorrect(
      'Remove single points of failure.; Automate wherever possible.',
      q,
    ),
    true,
  )
  assert.equal(
    isObjectiveCorrect(
      'Automate wherever possible.; Remove single points of failure.',
      q,
    ),
    true,
  )
  assert.equal(isObjectiveCorrect('Remove single points of failure.', q), false)
  assert.equal(
    isObjectiveCorrect(
      'Remove single points of failure.; Always choose to pay as you go.',
      q,
    ),
    false,
  )
})

test('a semicolon inside one option is not split into extra choices', () => {
  const q = {
    id: 'semi',
    type: 'multi_select',
    options: [
      'Block public access; then check the policy',
      'Enable versioning',
      'Delete the bucket',
    ],
    correctIndexes: [0, 1],
  }
  assert.equal(
    isObjectiveCorrect(
      JSON.stringify([
        'Block public access; then check the policy',
        'Enable versioning',
      ]),
      q,
    ),
    true,
  )
  assert.equal(
    isObjectiveCorrect('Block public access; then check the policy', q),
    false,
  )
})

test('scoreSavedQuestions remaps keys from correctAnswers when indexes are missing', () => {
  const score = scoreSavedQuestions(
    [
      {
        id: 'q1',
        type: 'multiple_choice',
        options: ['B', 'A', 'C'],
        correctAnswers: ['A'],
      },
      {
        id: 'q2',
        type: 'multi_select',
        options: ['X', 'Y', 'Z'],
        correctAnswers: ['Y', 'Z'],
      },
    ],
    { q1: 'A', q2: JSON.stringify(['Z', 'Y']) },
    [],
  )
  assert.equal(score.objectiveUngradable, 0)
  assert.equal(score.objectiveCorrect, 2)
  assert.equal(score.objectiveTotal, 2)
  assert.equal(score.overall, 100)
})

test('shouldKeepStoredBankScore only when bank payloads still have ungradable keys', () => {
  const ungradable = {
    objectiveCorrect: 1,
    objectiveTotal: 1,
    objectiveUngradable: 1,
    writtenTotal: 0,
    writtenGraded: 0,
    writtenAvg: null,
    overall: 100,
  }
  assert.equal(shouldKeepStoredBankScore(ungradable, { retrieval: 'bank' }), true)
  assert.equal(shouldKeepStoredBankScore(ungradable, { form: 'full' }), true)
  assert.equal(
    shouldKeepStoredBankScore({ ...ungradable, objectiveUngradable: 0 }, { retrieval: 'bank' }),
    false,
  )
  assert.equal(shouldKeepStoredBankScore(ungradable, { retrieval: 'semantic' }), false)
})

test('History grades raw HTML answers against sanitized options', () => {
  const q = {
    id: 'html-single',
    type: 'multiple_choice',
    options: ['Hybrid cloud', 'On-prem only', 'Serverless', 'Edge'],
    correctIndexes: [0],
  }
  assert.equal(isObjectiveCorrect('Hybrid <b>cloud</b>', q), true)
  assert.equal(indexOfOption(q.options, 'Hybrid <b>cloud</b>'), 0)
  const multi = {
    id: 'html-multi',
    type: 'multi_select',
    options: ['Hybrid cloud', 'On-prem only', 'Serverless'],
    correctIndexes: [0, 2],
  }
  assert.equal(
    isObjectiveCorrect(JSON.stringify(['Hybrid <b>cloud</b>', 'Serverless']), multi),
    true,
  )
})

test('bank-shaped length-1 correctIndexes grades without correctIndex/correctAnswer', () => {
  const q = {
    id: 'bank-single',
    type: 'multiple_choice',
    options: ['A', 'B', 'C', 'D'],
    correctIndexes: [0],
  }
  assert.equal(isObjectiveCorrect('A', q), true)
  assert.equal(isObjectiveCorrect('B', q), false)
  assert.equal(isObjectiveCorrect('', q), false)
  assert.equal(correctOptionText(q), 'A')
  assert.equal(expectedIndex(q), 0)
  const score = scoreAttempt([q], { 'bank-single': 'A' }, [])
  assert.equal(score.objectiveUngradable, 0)
  assert.equal(score.objectiveCorrect, 1)
  assert.equal(score.objectiveTotal, 1)
})

test('mixed bank singles (length-1 indexes only) plus multi keep full denominator', () => {
  const questions = [
    {
      id: 's1',
      type: 'multiple_choice',
      options: ['A', 'B'],
      correctIndexes: [0],
    },
    {
      id: 's2',
      type: 'multiple_choice',
      options: ['A', 'B'],
      correctIndexes: [1],
    },
    {
      id: 's3',
      type: 'multiple_choice',
      options: ['A', 'B'],
      correctIndexes: [0],
    },
    {
      id: 's4',
      type: 'multiple_choice',
      options: ['A', 'B'],
      correctIndexes: [0],
    },
    {
      id: 'm1',
      type: 'multi_select',
      options: ['W', 'X', 'Y', 'Z'],
      correctIndexes: [0, 2],
    },
  ]
  // 3 singles correct, 1 single wrong, 1 multi correct → 4/5 = 80
  const answers = {
    s1: 'A',
    s2: 'A', // wrong (key is B)
    s3: 'A',
    s4: 'A',
    m1: JSON.stringify(['W', 'Y']),
  }
  const score = scoreAttempt(questions, answers, [])
  assert.equal(score.objectiveUngradable, 0)
  assert.equal(score.objectiveCorrect, 4)
  assert.equal(score.objectiveTotal, 5)
  assert.equal(score.overall, 80)

  // Opposite mix: all singles correct, multi wrong → still 4/5, not 0/1
  const opposite = scoreAttempt(
    questions,
    {
      s1: 'A',
      s2: 'B',
      s3: 'A',
      s4: 'A',
      m1: JSON.stringify(['W']),
    },
    [],
  )
  assert.equal(opposite.objectiveUngradable, 0)
  assert.equal(opposite.objectiveCorrect, 4)
  assert.equal(opposite.objectiveTotal, 5)
  assert.equal(opposite.overall, 80)

  const fromSaved = scoreSavedQuestions(
    questions.map((q) => ({ ...q })),
    answers,
    [],
  )
  assert.equal(fromSaved.objectiveUngradable, 0)
  assert.equal(fromSaved.objectiveCorrect, 4)
  assert.equal(fromSaved.objectiveTotal, 5)
  assert.equal(fromSaved.overall, 80)
})
