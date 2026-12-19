import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildCohortReport,
  displayNameFor,
  isCohortReporter,
  isCohortStudentOwner,
  projectAttemptRow,
  projectProfileRow,
  studentReportKeys,
  studentOnlyFacts,
  type AttemptFact,
} from './cohortReport.ts'

const NOW = new Date('2026-12-12T15:00:00.000Z')

function attempt(
  owner: string,
  score: number,
  completedAt: string,
  scope = 'CLF-C02 Domain 1: Cloud Concepts (24% of scored content).',
  topicsJson: string | null = '["Domain 1: Cloud Concepts"]',
  questionResults: AttemptFact['questionResults'] = [],
): AttemptFact {
  return { owner, scorePercent: score, scope, topicsJson, completedAt, questionResults }
}

test('students are not cohort reporters', () => {
  assert.equal(isCohortReporter({ groups: ['foxtrot-students'] }), false)
  assert.equal(isCohortReporter({ groups: ['bank-reviewers'] }), false)
  assert.equal(isCohortReporter({ claims: { 'cognito:groups': 'cohort-reports' } }), true)
  assert.equal(isCohortReporter(null), false)
})

test('projectAttemptRow drops question text', () => {
  const fact = projectAttemptRow({
    owner: 'owner-1',
    scorePercent: 88,
    scope: 'CLF-C02 Domain 1: Cloud Concepts',
    topicsJson: '["Domain 1: Cloud Concepts"]',
    completedAt: '2026-12-10T00:00:00.000Z',
    payloadJson: 'SECRET_STEM do not leak',
    questionCount: 10,
  })
  assert.ok(fact)
  assert.equal(JSON.stringify(fact).includes('SECRET_STEM'), false)
  assert.equal('payloadJson' in fact, false)
  assert.equal(projectAttemptRow({ owner: '', scorePercent: 1, completedAt: '2026-12-01T00:00:00.000Z' }), null)
})

test('projectProfileRow drops tutor notes', () => {
  const profile = projectProfileRow({
    owner: 'owner-1',
    preferredName: 'Ada',
    updatedAt: '2026-12-01T00:00:00.000Z',
    notesForTutor: 'SECRET_NOTE',
    courseConfidence: 2,
  })
  assert.deepEqual(profile, {
    owner: 'owner-1',
    preferredName: 'Ada',
    updatedAt: '2026-12-01T00:00:00.000Z',
  })
  assert.equal(JSON.stringify(profile).includes('SECRET_NOTE'), false)
  assert.equal(projectProfileRow({ preferredName: 'Ada' }), null)
})

test('empty cohort has no students and no trend', () => {
  const report = buildCohortReport([], [], NOW)
  assert.equal(report.studentCount, 0)
  assert.equal(report.cohortAvgScore, null)
  assert.equal(report.scoreTrend, null)
  assert.equal(report.attemptTrend, null)
  assert.equal(report.needsSupportCount, 0)
  assert.equal(report.weeklySeries.length, 8)
  assert.equal(report.scoreBands.reduce((sum, band) => sum + band.count, 0), 0)
})

test('a profile with no attempts needs support for inactivity', () => {
  const report = buildCohortReport(
    [],
    [{ owner: 'abc12345', preferredName: '  Ada   Lovelace ', updatedAt: '2026-12-01T00:00:00.000Z' }],
    NOW,
  )
  assert.equal(report.studentCount, 1)
  assert.equal(report.students[0]?.displayName, 'Ada Lovelace')
  assert.equal(report.students[0]?.attemptCount, 0)
  assert.equal(report.students[0]?.needsSupport, true)
  assert.equal(report.students[0]?.supportReason, 'inactive')
  assert.equal(report.scoreBands.find((band) => band.id === 'none')?.count, 1)
})

test('display name falls back to an owner suffix', () => {
  assert.equal(displayNameFor('pool::abcd1234', ' '), 'Student 1234')
  assert.equal(displayNameFor('zzzz', null), 'Student zzzz')
  assert.equal(displayNameFor('pool::abcd1234', 'ada@school.edu'), 'Student 1234')
})

test('email owners show the directory name instead of Student .com', () => {
  const owner = 'sub::codeplatoonidc_ada.lovelace@school.edu'
  assert.equal(displayNameFor(owner, '', 'Ada Lovelace'), 'Ada Lovelace')
  assert.equal(displayNameFor(owner, 'Ada', 'Directory Name'), 'Ada')
  assert.equal(displayNameFor(owner, '', ''), 'Ada Lovelace')
  assert.equal(displayNameFor(owner, '', '').includes('.com'), false)
})

test('directory names fill the cohort table when no profile exists', () => {
  const owner = 'sub::codeplatoonidc_ada.lovelace@school.edu'
  const report = buildCohortReport(
    [attempt(owner, 90, '2026-12-11T00:00:00.000Z')],
    [],
    NOW,
    { 'ada.lovelace@school.edu': 'Ada Lovelace' },
  )
  assert.equal(report.students[0]?.displayName, 'Ada Lovelace')
})

test('a recent high score is on track and a low score needs support', () => {
  const report = buildCohortReport(
    [
      attempt('high', 92, '2026-12-11T00:00:00.000Z'),
      attempt('low', 69.9, '2026-12-11T00:00:00.000Z'),
      attempt('edge', 70, '2026-12-11T00:00:00.000Z'),
    ],
    [],
    NOW,
  )
  const byOwner = new Map(report.students.map((student) => [student.ownerKey, student]))
  assert.equal(byOwner.get('high')?.needsSupport, false)
  assert.equal(byOwner.get('low')?.supportReason, 'low_score')
  assert.equal(byOwner.get('edge')?.needsSupport, false)
  assert.equal(report.students[0]?.needsSupport, true)
})

test('fourteen days of quiet is inactive and the boundary stays active', () => {
  const cutoff = '2026-11-28T15:00:00.000Z'
  const justBefore = '2026-11-28T14:59:59.999Z'
  const report = buildCohortReport(
    [
      attempt('boundary', 95, cutoff),
      attempt('quiet', 95, justBefore),
    ],
    [],
    NOW,
  )
  const byOwner = new Map(report.students.map((student) => [student.ownerKey, student]))
  assert.equal(byOwner.get('boundary')?.needsSupport, false)
  assert.equal(byOwner.get('quiet')?.supportReason, 'inactive')
})

test('an old low score is both inactive and below 70', () => {
  const report = buildCohortReport(
    [attempt('both', 40, '2026-11-01T00:00:00.000Z')],
    [],
    NOW,
  )
  assert.equal(report.students[0]?.supportReason, 'both')
  assert.equal(report.needsSupportCount, 1)
})

test('projectAttemptRow keeps question ids and drops stems', () => {
  const fact = projectAttemptRow({
    owner: 'owner-1',
    scorePercent: 50,
    scope: 'CLF-C02 Domain 1: Cloud Concepts',
    topicsJson: '["CLF-C02"]',
    completedAt: '2026-12-10T00:00:00.000Z',
    payloadJson: JSON.stringify({
      questionSource: 'bank',
      questions: [
        { id: 'clf:a.csv:1', stem: 'SECRET_STEM', correct: true },
        { id: 'clf:a.csv:2', stem: 'OTHER_STEM', correct: false },
      ],
    }),
  })
  assert.ok(fact)
  assert.deepEqual(fact.questionResults, [
    { id: 'clf:a.csv:1', correct: true },
    { id: 'clf:a.csv:2', correct: false },
  ])
  assert.equal(JSON.stringify(fact).includes('SECRET_STEM'), false)
  assert.equal('payloadJson' in fact, false)
})

test('mixed-domain attempts score each tagged question in its own domain', () => {
  const report = buildCohortReport(
    [
      {
        owner: 'ada',
        scorePercent: 50,
        scope: 'CLF-C02 Domain 1: Cloud Concepts (24% of scored content).',
        topicsJson: '["CLF-C02"]',
        completedAt: '2026-12-11T00:00:00.000Z',
        questionResults: [
          { id: 'clf:a.csv:1', correct: true },
          { id: 'clf:a.csv:2', correct: false },
        ],
      },
    ],
    [],
    NOW,
    {},
    [
      { id: 'clf:a.csv:1', cert: 'clf', domainNumber: 1 },
      { id: 'clf:a.csv:2', cert: 'clf', domainNumber: 4 },
    ],
  )
  const student = report.students[0]
  assert.equal(student?.weakestDomain, 'CLF-C02 · 4. Billing, Pricing, and Support')
  assert.equal(student?.domainAverages.length, 2)
  assert.equal(
    student?.domainAverages.find((row) => row.key === 'clf:1')?.avgScore,
    100,
  )
  assert.equal(
    student?.domainAverages.find((row) => row.key === 'clf:4')?.avgScore,
    0,
  )
})

test('untagged questions affect overall score only', () => {
  const report = buildCohortReport(
    [
      {
        owner: 'ada',
        scorePercent: 50,
        scope: 'CLF-C02 Domain 1: Cloud Concepts (24% of scored content).',
        topicsJson: '["CLF-C02"]',
        completedAt: '2026-12-11T00:00:00.000Z',
        questionResults: [
          { id: 'clf:a.csv:1', correct: true },
          { id: 'clf:a.csv:2', correct: false },
        ],
      },
    ],
    [],
    NOW,
    {},
    [{ id: 'clf:a.csv:1', cert: 'clf', domainNumber: 2 }],
  )
  assert.equal(report.students[0]?.avgScore, 50)
  assert.equal(report.students[0]?.weakestDomain, 'CLF-C02 · 2. Security and Compliance')
  assert.equal(report.students[0]?.domainAverages.length, 1)
})

test('full exam with tagged questions produces domain averages', () => {
  const report = buildCohortReport(
    [
      {
        owner: 'ada',
        scorePercent: 50,
        scope: 'CLF-C02 full practice exam',
        topicsJson: '["CLF-C02"]',
        completedAt: '2026-12-11T00:00:00.000Z',
        questionResults: [
          { id: 'clf:a.csv:1', correct: false },
          { id: 'clf:a.csv:2', correct: true },
        ],
      },
    ],
    [],
    NOW,
    {},
    [
      { id: 'clf:a.csv:1', cert: 'clf', domainNumber: 3 },
      { id: 'clf:a.csv:2', cert: 'clf', domainNumber: 3 },
    ],
  )
  assert.equal(
    report.students[0]?.weakestDomain,
    'CLF-C02 · 3. Cloud Technology and Services',
  )
})

test('an official attempt whose scope has no cert token still scores domains from bank tags', () => {
  const chapter = projectAttemptRow({
    owner: 'ada',
    scorePercent: 100,
    scope: 'Chapter 12',
    topicsJson: '["CLF-C02"]',
    completedAt: '2026-12-11T00:00:00.000Z',
    payloadJson: JSON.stringify({
      questionSource: 'bank',
      retrieval: 'bank',
      questions: [
        {
          id: 'clf:a.csv:1',
          stem: 'SECRET_STEM',
          correct: true,
          domainNumber: null,
        },
      ],
    }),
  })
  const vpc = projectAttemptRow({
    owner: 'ada',
    scorePercent: 0,
    scope: 'Amazon VPC',
    topicsJson: '["Amazon VPC"]',
    completedAt: '2026-12-11T01:00:00.000Z',
    payloadJson: JSON.stringify({
      questionSource: 'bank',
      retrieval: 'bank',
      questions: [
        {
          id: 'clf:a.csv:2',
          stem: 'OTHER_STEM',
          correct: false,
          domainNumber: null,
        },
      ],
    }),
  })
  assert.ok(chapter)
  assert.ok(vpc)
  assert.equal('payloadJson' in chapter, false)
  assert.equal('payloadJson' in vpc, false)
  const report = buildCohortReport(
    [chapter, vpc],
    [],
    NOW,
    {},
    [
      { id: 'clf:a.csv:1', cert: 'clf', domainNumber: 1 },
      { id: 'clf:a.csv:2', cert: 'clf', domainNumber: 3 },
    ],
  )
  const student = report.students[0]
  assert.equal(student?.domainAverages.length, 2)
  assert.equal(
    student?.domainAverages.find((row) => row.key === 'clf:1')?.avgScore,
    100,
  )
  assert.equal(
    student?.domainAverages.find((row) => row.key === 'clf:3')?.avgScore,
    0,
  )
  assert.equal(
    student?.weakestDomain,
    'CLF-C02 · 3. Cloud Technology and Services',
  )
})

test('an old payload with domainNumber null still scores from the bank lookup', () => {
  const fact = projectAttemptRow({
    owner: 'ada',
    scorePercent: 100,
    scope: 'CLF-C02 Domain 1: Cloud Concepts (24% of scored content).',
    topicsJson: '["CLF-C02"]',
    completedAt: '2026-12-11T00:00:00.000Z',
    payloadJson: JSON.stringify({
      questionSource: 'bank',
      questions: [
        {
          id: 'clf:a.csv:9',
          stem: 'SECRET_STEM',
          domainNumber: null,
          correct: true,
        },
      ],
    }),
  })
  assert.ok(fact)
  assert.equal(JSON.stringify(fact).includes('SECRET_STEM'), false)
  const report = buildCohortReport(
    [fact],
    [],
    NOW,
    {},
    [{ id: 'clf:a.csv:9', cert: 'clf', domainNumber: 2 }],
  )
  assert.equal(
    report.students[0]?.weakestDomain,
    'CLF-C02 · 2. Security and Compliance',
  )
  assert.equal(
    report.students[0]?.domainAverages.find((row) => row.key === 'clf:2')
      ?.avgScore,
    100,
  )
  assert.equal(
    report.domainAverages.some((row) => row.label.includes('Cloud Concepts')),
    false,
  )
})

test('default Domain 1 scope with mixed question domains does not mark every question as Cloud Concepts', () => {
  const report = buildCohortReport(
    [
      {
        owner: 'ada',
        scorePercent: 0,
        scope: 'CLF-C02 Domain 1: Cloud Concepts (24% of scored content).',
        topicsJson: '["CLF-C02"]',
        completedAt: '2026-12-11T00:00:00.000Z',
        questionResults: [{ id: 'clf:a.csv:9', correct: false }],
      },
    ],
    [],
    NOW,
    {},
    [{ id: 'clf:a.csv:9', cert: 'clf', domainNumber: 2 }],
  )
  assert.equal(
    report.students[0]?.weakestDomain,
    'CLF-C02 · 2. Security and Compliance',
  )
  assert.equal(
    report.domainAverages.some((row) => row.label.includes('Cloud Concepts')),
    false,
  )
})

test('the newer profile name wins', () => {
  const report = buildCohortReport(
    [],
    [
      { owner: 'ada', preferredName: 'Old', updatedAt: '2026-01-01T00:00:00.000Z' },
      { owner: 'ada', preferredName: 'New', updatedAt: '2026-06-01T00:00:00.000Z' },
    ],
    NOW,
  )
  assert.equal(report.students.length, 1)
  assert.equal(report.students[0]?.displayName, 'New')
})

test('recent scores keep the latest twelve', () => {
  const attempts = Array.from({ length: 14 }, (_, index) =>
    attempt('ada', 80 + index, `2026-12-${String(index + 1).padStart(2, '0')}T00:00:00.000Z`),
  )
  const report = buildCohortReport(attempts, [], new Date('2026-12-20T00:00:00.000Z'))
  assert.equal(report.students[0]?.attemptCount, 14)
  assert.equal(report.students[0]?.recentScores.length, 12)
  assert.equal(report.students[0]?.recentScores[0]?.score, 82)
  assert.equal(report.students[0]?.recentScores.at(-1)?.score, 93)
})

test('score and attempt trends compare the last seven days with the seven before', () => {
  const report = buildCohortReport(
    [
      attempt('ada', 60, '2026-12-01T00:00:00.000Z'),
      attempt('ada', 80, '2026-12-10T00:00:00.000Z'),
      attempt('ada', 90, '2026-12-11T00:00:00.000Z'),
    ],
    [],
    NOW,
  )
  assert.equal(report.attemptsLast7Days, 2)
  assert.equal(report.attemptTrend, 1)
  assert.equal(report.scoreTrend, 25)
  assert.equal(report.cohortAvgScore, 76.7)
})

test('staff and test owners are not cohort students', () => {
  assert.equal(
    isCohortStudentOwner('sub-1::codeplatoonidc_ada.lovelace@school.edu'),
    true,
  )
  assert.equal(isCohortStudentOwner('sub-2::codeplatoonidc_steve'), false)
  assert.equal(isCohortStudentOwner('sub-3::codeplatoonidc_testy'), false)
  assert.equal(isCohortStudentOwner('sub-4::codeplatoonidc_errick'), false)
  assert.equal(isCohortStudentOwner('sub-5::codeplatoonidc_eden'), false)
  assert.equal(isCohortStudentOwner(''), false)
})

test('student-only facts drop staff attempts and profiles before averages', () => {
  const student = 'sub-a::codeplatoonidc_ada.lovelace@school.edu'
  const staff = 'sub-b::codeplatoonidc_steve'
  const filtered = studentOnlyFacts(
    [
      attempt(student, 90, '2026-12-11T00:00:00.000Z'),
      attempt(staff, 10, '2026-12-11T00:00:00.000Z'),
    ],
    [
      { owner: student, preferredName: 'Ada', updatedAt: '2026-12-01T00:00:00.000Z' },
      { owner: staff, preferredName: 'Steve', updatedAt: '2026-12-01T00:00:00.000Z' },
    ],
  )
  const report = buildCohortReport(filtered.attempts, filtered.profiles, NOW)
  assert.equal(report.studentCount, 1)
  assert.equal(report.students[0]?.displayName, 'Ada')
  assert.equal(report.cohortAvgScore, 90)
  assert.equal(report.attemptsLast7Days, 1)
})

test('report objects only expose aggregate fields', () => {
  const report = buildCohortReport(
    [attempt('ada', 80, '2026-12-11T00:00:00.000Z')],
    [{ owner: 'ada', preferredName: 'Ada', updatedAt: '2026-12-01T00:00:00.000Z' }],
    NOW,
  )
  const student = report.students[0]
  assert.ok(student)
  assert.deepEqual(Object.keys(student).sort(), [...studentReportKeys()].sort())
  const encoded = JSON.stringify(report)
  assert.equal(encoded.includes('payloadJson'), false)
  assert.equal(encoded.includes('notesForTutor'), false)
  assert.equal(encoded.includes('SECRET'), false)
  assert.equal(encoded.includes('SECRET_STEM'), false)
  assert.equal(encoded.includes('questionResults'), false)
})
