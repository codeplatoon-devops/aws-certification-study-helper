import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  allocateFullExam,
  answerKeyMode,
  applyAnswerSelection,
  attemptOwner,
  bankItemSourceUrl,
  buildBoundBankSaveQuestions,
  CURRENCY_TTL_MS,
  gradeStoredBankAnswer,
  isBankReviewer,
  bumpWrongOptionCounts,
  dominantWrongOption,
  drawableValidItems,
  isCurrencyFresh,
  isCurrencyQuarantined,
  isStaffFlagged,
  missRateSummary,
  wrongOptionIndexes,
  notesWithSource,
  optionsArePermutation,
  preferCurrencyFresh,
  presentBankItem,
  repairAnswerKey,
  repairStoredChoices,
  requireRemappedIndexes,
  reviewNoteUpdate,
  sampleItems,
  toStudentBankQuestion,
  type StoredBankItem,
} from './bankReview.ts'
import { signDrawToken, verifyDrawToken } from './drawToken.ts'

const item: StoredBankItem = {
  id: 'clf:file:1',
  cert: 'clf',
  stem: 'Choose TWO',
  options: ['A', 'B', 'C', 'D'],
  correctIndexes: [0, 1],
  multiSelect: true,
  explanations: ['Both A and B apply.'],
  tags: [],
  domainNumber: 2,
  status: 'valid',
}

test('students are not reviewers', () => {
  assert.equal(isBankReviewer({ groups: ['foxtrot-students'] }), false)
  assert.equal(isBankReviewer({ claims: { 'cognito:groups': 'bank-reviewers' } }), true)
  assert.equal(isBankReviewer(null), false)
})

test('toStudentBankQuestion strips br tags from live Dynamo stems', () => {
  const shown = toStudentBankQuestion(
    {
      ...item,
      stem: 'On premises and AWS. <br/> What architecture is this?',
      options: ['Hybrid <b>cloud</b>', 'On-prem only', 'All serverless', 'Edge only'],
      multiSelect: false,
      correctIndexes: [0],
    },
    () => 0,
  )
  assert.doesNotMatch(shown.stem, /<br/i)
  assert.match(shown.stem, /What architecture is this/)
  assert.ok(shown.options.every((option) => !/<[a-z]/i.test(option)))
  assert.ok(shown.options.includes('Hybrid cloud'))
})

test('toStudentBankQuestion exposes permanentLabel when permanentNumber is set', () => {
  const shown = toStudentBankQuestion({ ...item, permanentNumber: 7 }, () => 0)
  assert.equal(shown.permanentLabel, 'CLF-0007')
})

test('requireRemappedIndexes maps shuffled options and throws on miss', () => {
  assert.deepEqual(requireRemappedIndexes(['B', 'A', 'C'], ['A', 'B']), [1, 0])
  assert.throws(
    () => requireRemappedIndexes(['A', 'B'], ['C']),
    /map the answer key/i,
  )
  assert.throws(() => requireRemappedIndexes(['A', 'B'], []), /missing/i)
})

test('optionsArePermutation accepts shuffled options and rejects edits', () => {
  assert.equal(optionsArePermutation(['B', 'A', 'C'], ['A', 'B', 'C']), true)
  assert.equal(optionsArePermutation(['A', 'B'], ['A', 'B', 'C']), false)
  assert.equal(optionsArePermutation(['A', 'X', 'C'], ['A', 'B', 'C']), false)
  assert.equal(
    optionsArePermutation(['Hybrid cloud', 'On-prem'], ['Hybrid <b>cloud</b>', 'On-prem']),
    true,
  )
})

test('buildBoundBankSaveQuestions binds ids, forces type, and rejects tampering', () => {
  const single: StoredBankItem = {
    ...item,
    id: 'clf:file:1',
    stem: 'Pick one',
    multiSelect: false,
    correctIndexes: [0],
    options: ['A', 'B', 'C', 'D'],
  }
  const multi: StoredBankItem = {
    ...item,
    id: 'clf:file:2',
    stem: 'Choose TWO',
    multiSelect: true,
    correctIndexes: [0, 1],
    options: ['W', 'X', 'Y', 'Z'],
  }
  const results = [
    { id: single.id, correctAnswers: ['A'], explanation: 'A is right' },
    { id: multi.id, correctAnswers: ['W', 'X'], explanation: 'Both' },
  ]
  const itemsById = new Map([
    [single.id, single],
    [multi.id, multi],
  ])
  const ok = buildBoundBankSaveQuestions({
    clientQuestions: [
      {
        id: multi.id,
        type: 'written',
        stem: multi.stem,
        options: ['X', 'W', 'Z', 'Y'],
      },
      {
        id: single.id,
        type: 'written',
        stem: single.stem,
        options: ['B', 'A', 'D', 'C'],
      },
    ],
    expectedIds: [single.id, multi.id],
    itemsById,
    results,
  })
  assert.equal(ok.length, 2)
  assert.equal(ok[0].id, multi.id)
  assert.equal(ok[0].examNumber, 1)
  assert.equal(ok[0].type, 'multi_select')
  assert.deepEqual(ok[0].correctIndexes, [1, 0])
  assert.equal(ok[1].id, single.id)
  assert.equal(ok[1].examNumber, 2)
  assert.equal(ok[1].type, 'multiple_choice')
  assert.deepEqual(ok[1].correctIndexes, [1])

  assert.throws(
    () =>
      buildBoundBankSaveQuestions({
        clientQuestions: [
          {
            id: single.id,
            type: 'multiple_choice',
            stem: single.stem,
            options: single.options,
          },
        ],
        expectedIds: [single.id, multi.id],
        itemsById,
        results,
      }),
    /count does not match/i,
  )
  assert.throws(
    () =>
      buildBoundBankSaveQuestions({
        clientQuestions: [
          {
            id: single.id,
            type: 'multiple_choice',
            stem: single.stem,
            options: ['A', 'B', 'C', 'EDITED'],
          },
          {
            id: multi.id,
            type: 'multi_select',
            stem: multi.stem,
            options: multi.options,
          },
        ],
        expectedIds: [single.id, multi.id],
        itemsById,
        results,
      }),
    /options do not match/i,
  )
})

test('buildBoundBankSaveQuestions keeps tags and official source URL from notes', () => {
  const stored: StoredBankItem = {
    ...item,
    id: 'clf:file:9',
    stem: 'What is a Region?',
    multiSelect: false,
    correctIndexes: [0],
    options: ['Geographic area', 'One AZ', 'One edge', 'One VPC'],
    tags: ['CLF-C02', 'infrastructure'],
    notes:
      'Spot-check. Source: https://docs.aws.amazon.com/whitepapers/latest/aws-overview/global-infrastructure.html',
    permanentNumber: 42,
  }
  const saved = buildBoundBankSaveQuestions({
    clientQuestions: [
      {
        id: stored.id,
        type: 'multiple_choice',
        stem: stored.stem,
        options: stored.options,
      },
    ],
    expectedIds: [stored.id],
    itemsById: new Map([[stored.id, stored]]),
    results: [
      {
        id: stored.id,
        correctAnswers: ['Geographic area'],
        explanation: 'Regions contain AZs.',
      },
    ],
  })
  assert.equal(saved.length, 1)
  assert.deepEqual(saved[0].tags, ['CLF-C02', 'infrastructure'])
  assert.equal(
    saved[0].sourceUrl,
    'https://docs.aws.amazon.com/whitepapers/latest/aws-overview/global-infrastructure.html',
  )
  assert.equal(saved[0].examNumber, 1)
  assert.equal(saved[0].permanentLabel, 'CLF-0042')
})

test('gradeStoredBankAnswer matches sanitized student options to raw stored keys', () => {
  const stored = {
    ...item,
    stem: 'Pick one',
    multiSelect: false,
    correctIndexes: [0],
    options: ['Hybrid <b>cloud</b>', 'On-prem only', 'Serverless', 'Edge'],
  }
  const shown = toStudentBankQuestion(stored, () => 0)
  assert.ok(shown.options.includes('Hybrid cloud'))
  const graded = gradeStoredBankAnswer(stored, 'Hybrid cloud')
  assert.equal(graded.correct, true)
  assert.deepEqual(graded.correctAnswers, ['Hybrid cloud'])
  assert.deepEqual(
    requireRemappedIndexes(shown.options, graded.correctAnswers).length,
    1,
  )
})

test('shuffling keeps the same correct option texts', () => {
  let n = 0
  const seq = [0.9, 0.1, 0.6, 0.2]
  const shown = presentBankItem(item, () => seq[n++] ?? 0)
  const correct = shown.correctIndexes.map((index) => shown.options[index]).sort()
  assert.deepEqual(correct, ['A', 'B'])
  assert.equal(shown.options.length, 4)
  assert.notDeepEqual(shown.correctIndexes, [0, 1])
})

test('student draw omits the answer key and explanation', () => {
  const shown = toStudentBankQuestion({ ...item, notes: 'currency audit' }, () => 0)
  assert.equal('correctIndexes' in shown, false)
  assert.equal('notes' in shown, false)
  assert.equal('correctIndex' in shown, false)
  assert.equal('explanation' in shown, false)
  assert.equal(shown.domainNumber, 2)
  assert.equal(shown.type, 'multi_select')
  assert.equal(shown.options.length, 4)
})

test('bank grading uses option text after a shuffle', () => {
  let n = 0
  const shown = presentBankItem(item, () => [0.9, 0.1, 0.6, 0.2][n++] ?? 0)
  const picked = shown.correctIndexes.map((index) => shown.options[index])
  const graded = gradeStoredBankAnswer(item, JSON.stringify(picked))
  assert.equal(graded.correct, true)
  assert.deepEqual(graded.correctAnswers.sort(), ['A', 'B'])
  assert.equal(graded.explanation, 'Both A and B apply.')
  assert.equal(gradeStoredBankAnswer(item, JSON.stringify(['A'])).correct, false)
  assert.equal(gradeStoredBankAnswer(item, '').correct, false)
})

test('a full exam fills each domain before using untagged items', () => {
  const items = [
    { id: 'd1-a', domainNumber: 1 },
    { id: 'd1-b', domainNumber: 1 },
    { id: 'd2-a', domainNumber: 2 },
    { id: 'u1', domainNumber: null },
    { id: 'u2', domainNumber: null },
  ]
  const result = allocateFullExam(
    items,
    [
      { number: 1, count: 2 },
      { number: 2, count: 2 },
    ],
    () => 0,
  )
  assert.deepEqual(
    result.picked.map((row) => row.id).sort(),
    ['d1-a', 'd1-b', 'd2-a', 'u2'],
  )
  assert.equal(result.untagged, 1)
  assert.equal(result.picked.find((row) => row.id === 'u2')?.domainNumber, null)
  assert.deepEqual(result.counts, [
    { number: 1, count: 2 },
    { number: 2, count: 1 },
  ])
})

test('a full exam prefers currency-fresh items inside each domain', () => {
  const items = [
    { id: 'd1-stale-a', domainNumber: 1, fresh: false },
    { id: 'd1-stale-b', domainNumber: 1, fresh: false },
    { id: 'd1-fresh', domainNumber: 1, fresh: true },
    { id: 'd2-stale', domainNumber: 2, fresh: false },
    { id: 'u-stale', domainNumber: null, fresh: false },
    { id: 'u-fresh', domainNumber: null, fresh: true },
  ]
  const result = allocateFullExam(
    items,
    [
      { number: 1, count: 2 },
      { number: 2, count: 2 },
    ],
    () => 0.999,
    (row) => row.fresh,
  )
  const ids = result.picked.map((row) => row.id)
  assert.deepEqual(ids, ['d1-fresh', 'd1-stale-a', 'd2-stale', 'u-fresh'])
  assert.deepEqual(result.counts, [
    { number: 1, count: 2 },
    { number: 2, count: 1 },
  ])
})

test('a short bank does not borrow another domain', () => {
  const result = allocateFullExam(
    [{ id: 'd1', domainNumber: 1 }],
    [
      { number: 1, count: 1 },
      { number: 2, count: 2 },
    ],
    () => 0,
  )
  assert.deepEqual(
    result.picked.map((row) => row.id),
    ['d1'],
  )
  assert.equal(result.counts.find((row) => row.number === 2)?.count, 0)
})

test('a draw token cannot carry more than 65 questions', () => {
  const secret = 'test-draw-secret'
  const now = 1_700_000_000_000
  const ids = Array.from({ length: 66 }, (_, index) => `q${index}`)
  const tooMany = signDrawToken({ owner: 'sub::student', ids, now, secret })
  const rejected = verifyDrawToken(tooMany, 'sub::student', now, secret)
  assert.equal(rejected.ok, false)
  if (!rejected.ok) assert.equal(rejected.reason, 'draw token has too many questions')
  const sixtyFive = signDrawToken({
    owner: 'sub::student',
    ids: ids.slice(0, 65),
    now,
    secret,
  })
  assert.equal(verifyDrawToken(sixtyFive, 'sub::student', now, secret).ok, true)
})

test('sample does not return more items than exist', () => {
  const picked = sampleItems([1, 2, 3], 10, () => 0)
  assert.equal(picked.length, 3)
})

test('a draw token grades only its own questions for that student', () => {
  const secret = 'test-draw-secret'
  const now = 1_700_000_000_000
  const token = signDrawToken({
    owner: 'sub::codeplatoonidc_testy',
    ids: ['aif:aip.csv:12', 'aif:aip.csv:53'],
    now,
    secret,
  })
  const ok = verifyDrawToken(token, 'sub::codeplatoonidc_testy', now + 1000, secret)
  assert.equal(ok.ok, true)
  if (ok.ok) assert.deepEqual(ok.ids, ['aif:aip.csv:12', 'aif:aip.csv:53'])
  assert.equal(
    verifyDrawToken(token, 'sub::codeplatoonidc_steve', now + 1000, secret).ok,
    false,
  )
  assert.equal(verifyDrawToken(token, 'sub::codeplatoonidc_testy', now + 5 * 60 * 60 * 1000, secret).ok, false)
  assert.equal(
    verifyDrawToken(token, 'sub::codeplatoonidc_testy', now + 5 * 60 * 60 * 1000, secret, {
      allowExpired: true,
    }).ok,
    true,
  )
  assert.equal(verifyDrawToken(`${token}x`, 'sub::codeplatoonidc_testy', now, secret).ok, false)
  assert.equal(attemptOwner({ sub: 'sub', username: 'codeplatoonidc_testy' }), 'sub::codeplatoonidc_testy')
})

test('a repaired single key grades the newly selected choice', () => {
  const options = ['AWS TCO Calculator', 'AWS Pricing Calculator', 'AWS Budgets', 'Cost Explorer']
  const repaired = repairAnswerKey(options, [1], 'Which tool estimates the cost of a new workload?')
  assert.equal(repaired.ok, true)
  if (!repaired.ok) return
  assert.deepEqual(repaired.correctIndexes, [1])
  assert.equal(repaired.multiSelect, false)
  const graded = gradeStoredBankAnswer(
    { ...item, stem: 'Which tool estimates the cost of a new workload?', options, correctIndexes: repaired.correctIndexes, multiSelect: repaired.multiSelect },
    'AWS Pricing Calculator',
  )
  assert.equal(graded.correct, true)
  assert.equal(
    gradeStoredBankAnswer(
      { ...item, options, correctIndexes: repaired.correctIndexes, multiSelect: false },
      'AWS TCO Calculator',
    ).correct,
    false,
  )
})

test('Choose TWO repair requires two stored choices', () => {
  const options = ['elasticity', 'scalability', 'agility', 'durability']
  const repaired = repairAnswerKey(options, [0, 2], 'Which benefits apply? (Choose TWO)')
  assert.equal(repaired.ok, true)
  if (!repaired.ok) return
  assert.deepEqual(repaired.correctIndexes, [0, 2])
  assert.equal(repaired.multiSelect, true)
  const short = repairAnswerKey(options, [0], 'Which benefits apply? (Choose TWO)')
  assert.equal(short.ok, false)
  if (!short.ok) assert.match(short.reason, /choose 2/)
  const none = repairAnswerKey(options, [], 'Which benefits apply? (Choose TWO)')
  assert.equal(none.ok, false)
  if (!none.ok) assert.match(none.reason, /choose 2/)
  const flipped = repairAnswerKey(options, [2, 0], 'Which benefits apply? (Choose TWO)')
  assert.equal(flipped.ok, true)
  if (flipped.ok) assert.deepEqual(flipped.correctIndexes, [0, 2])
})

test('repair rejects an index that is not a stored choice', () => {
  const missing = repairAnswerKey(['A', 'B', 'C'], [3], 'Which one?')
  assert.equal(missing.ok, false)
  const duplicate = repairAnswerKey(['A', 'B', 'C'], [1, 1], 'Which one?')
  assert.equal(duplicate.ok, false)
  const empty = repairAnswerKey(['A', 'B', 'C'], [], 'Which one?')
  assert.equal(empty.ok, false)
})

test('a multi-select key can be reduced to one choice when the stem does not say Choose N', () => {
  const repaired = repairAnswerKey(['A', 'B', 'C', 'D'], [2], 'Which statement is true?', 2)
  assert.equal(repaired.ok, true)
  if (!repaired.ok) return
  assert.deepEqual(repaired.correctIndexes, [2])
  assert.equal(repaired.multiSelect, false)
})

test('a one-key item rejects a second key', () => {
  const rejected = repairAnswerKey(['A', 'B', 'C', 'D'], [0, 1], 'Which one?', 1)
  assert.equal(rejected.ok, false)
  if (!rejected.ok) assert.match(rejected.reason, /one correct choice/)
  const kept = repairAnswerKey(['A', 'B', 'C', 'D'], [2], 'Which one?', 1)
  assert.equal(kept.ok, true)
})

test('an omitted review note is not cleared', () => {
  assert.deepEqual(reviewNoteUpdate(undefined), { write: false, notes: '' })
  assert.deepEqual(reviewNoteUpdate('  kept  '), { write: true, notes: 'kept' })
  assert.deepEqual(reviewNoteUpdate(''), { write: true, notes: '' })
})

test('clicking a choice replaces a single key and toggles a multi key', () => {
  assert.equal(answerKeyMode('Which one?', 1), 'single')
  assert.equal(answerKeyMode('Which apply? (Choose TWO)', 1), 'multi')
  assert.equal(answerKeyMode('Which statement is true?', 2), 'multi')
  assert.deepEqual(applyAnswerSelection('single', [0], 2, 4), [2])
  assert.deepEqual(applyAnswerSelection('multi', [0, 1], 1, 4), [0])
  assert.deepEqual(applyAnswerSelection('multi', [0], 2, 4), [0, 2])
  assert.deepEqual(applyAnswerSelection('single', [0], 9, 4), [0])
})

test('a reviewer can replace a wrong choice and point the key at the new text', () => {
  const stored = ['AWS TCO Calculator', 'AWS Budgets', 'Cost Explorer', 'AWS Cost and Usage Report']
  const next = ['AWS Pricing Calculator', 'AWS Budgets', 'Cost Explorer', 'AWS Cost and Usage Report']
  const repaired = repairStoredChoices(
    stored,
    next,
    [0],
    'Which tool estimates the cost of a new workload?',
  )
  assert.equal(repaired.ok, true)
  if (!repaired.ok) return
  assert.deepEqual(repaired.options, next)
  assert.deepEqual(repaired.correctIndexes, [0])
  assert.equal(repaired.multiSelect, false)
  const graded = gradeStoredBankAnswer(
    {
      ...item,
      options: repaired.options,
      correctIndexes: repaired.correctIndexes,
      multiSelect: repaired.multiSelect,
    },
    'AWS Pricing Calculator',
  )
  assert.equal(graded.correct, true)
  assert.equal(
    gradeStoredBankAnswer(
      {
        ...item,
        options: repaired.options,
        correctIndexes: repaired.correctIndexes,
        multiSelect: false,
      },
      'AWS TCO Calculator',
    ).correct,
    false,
  )
})

test('replacing a choice keeps the count and rejects a blank or a duplicate', () => {
  const stored = ['A', 'B', 'C', 'D']
  const blank = repairStoredChoices(stored, ['', 'B', 'C', 'D'], [1], 'Which one?')
  assert.equal(blank.ok, false)
  if (!blank.ok) assert.match(blank.reason, /text/)
  const duplicate = repairStoredChoices(stored, ['B', 'B', 'C', 'D'], [0], 'Which one?')
  assert.equal(duplicate.ok, false)
  if (!duplicate.ok) assert.match(duplicate.reason, /same thing/)
  const dropped = repairStoredChoices(stored, ['A', 'B', 'C'], [0], 'Which one?')
  assert.equal(dropped.ok, false)
  if (!dropped.ok) assert.match(dropped.reason, /same number/)
})

test('currency freshness needs an official cite and a recent pass', () => {
  const now = Date.parse('2026-12-17T00:00:00.000Z')
  const url = 'https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html'
  assert.equal(isCurrencyFresh({ notes: '', currencyValidatedAt: new Date(now).toISOString() }, now), false)
  assert.equal(
    isCurrencyFresh(
      {
        sourceUrl: url,
        currencyValidatedAt: new Date(now - CURRENCY_TTL_MS - 1).toISOString(),
      },
      now,
    ),
    false,
  )
  assert.equal(
    isCurrencyFresh(
      {
        notes: `Spot-check. Source: ${url}`,
        currencyValidatedAt: new Date(now - 1000).toISOString(),
      },
      now,
    ),
    true,
  )
  assert.equal(bankItemSourceUrl({ notes: `Source: ${url}` }), url.replace(/\/$/, '') || url)
  assert.match(notesWithSource('Prior note.', url), /Prior note\. Source: https:\/\//)
})

test('drawableValidItems drops quarantined valid rows', () => {
  const rows = [
    { id: 'a', status: 'valid' as const, currencyQuarantined: false },
    { id: 'b', status: 'valid' as const, currencyQuarantined: true },
    { id: 'c', status: 'needs_edit' as const },
  ]
  assert.deepEqual(
    drawableValidItems(rows).map((row) => row.id),
    ['a'],
  )
  assert.equal(isCurrencyQuarantined({ currencyQuarantined: true }), true)
  assert.equal(
    isStaffFlagged({ currencyQuarantined: false, studentReportCount: 2 }),
    true,
  )
})

test('miss-rate and wrong-option counts stay deterministic', () => {
  assert.equal(missRateSummary({ attemptCount: 0, missCount: 0 }), null)
  assert.deepEqual(missRateSummary({ attemptCount: 4, missCount: 1 }), {
    attempts: 4,
    misses: 1,
    missRate: 25,
  })
  assert.deepEqual(
    wrongOptionIndexes(
      { options: ['A', 'B', 'C', 'D'], correctIndexes: [0] },
      'C',
    ),
    [2],
  )
  assert.deepEqual(
    wrongOptionIndexes(
      { options: ['Amazon S3.', 'Amazon EC2'], correctIndexes: [0] },
      'amazon   s3',
    ),
    [],
  )
  assert.deepEqual(
    wrongOptionIndexes(
      { options: ['Amazon S3.', 'Amazon EC2'], correctIndexes: [0] },
      'amazon   ec2',
    ),
    [1],
  )
  const bumped = bumpWrongOptionCounts('{"2":1}', [2, 2])
  assert.equal(bumped, '{"2":3}')
  assert.deepEqual(dominantWrongOption(bumped), { index: 2, count: 3 })
})

test('preferCurrencyFresh fills from stale only after fresh is exhausted', () => {
  const rows = [
    { id: 'fresh-a', fresh: true },
    { id: 'stale-a', fresh: false },
    { id: 'fresh-b', fresh: true },
    { id: 'stale-b', fresh: false },
  ]
  const picked = preferCurrencyFresh(rows, 3, (row) => row.fresh, () => 0)
  assert.equal(picked.length, 3)
  assert.equal(picked.filter((row) => row.fresh).length, 2)
  assert.equal(picked.filter((row) => !row.fresh).length, 1)
})
