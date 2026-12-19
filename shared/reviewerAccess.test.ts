import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BANK_REVIEWER_GROUP } from './bankReview.ts'
import { COHORT_REPORTS_GROUP } from './cohortReport.ts'
import {
  identityCenterUsername,
  isStaffUserType,
  reviewerTokenGroups,
  studentHoldsStaffGroup,
} from './reviewerAccess.ts'

test('a Student holding either staff group is flagged; staff and plain students are not', () => {
  assert.equal(studentHoldsStaffGroup('Student', [BANK_REVIEWER_GROUP]), true)
  assert.equal(studentHoldsStaffGroup(' student ', [COHORT_REPORTS_GROUP]), true)
  assert.equal(studentHoldsStaffGroup('Student', ['us-east-1_x_CodePlatoonIDC']), false)
  assert.equal(studentHoldsStaffGroup('TA', [BANK_REVIEWER_GROUP]), false)
  assert.equal(studentHoldsStaffGroup(null, [BANK_REVIEWER_GROUP]), false)
})

test('only Instructor and TA user types are staff', () => {
  assert.equal(isStaffUserType('Instructor'), true)
  assert.equal(isStaffUserType('ta'), true)
  assert.equal(isStaffUserType('Teaching Assistant'), true)
  assert.equal(isStaffUserType('Student'), false)
  assert.equal(isStaffUserType(''), false)
  assert.equal(isStaffUserType(undefined), false)
})

test('instructors and teaching assistants get both staff groups', () => {
  assert.deepEqual(reviewerTokenGroups('Instructor', []), [
    BANK_REVIEWER_GROUP,
    COHORT_REPORTS_GROUP,
  ])
  assert.deepEqual(reviewerTokenGroups('TA', ['cohort-reports']), [
    'cohort-reports',
    BANK_REVIEWER_GROUP,
  ])
})

test('students and a blank user type stay unchanged', () => {
  assert.equal(reviewerTokenGroups('Student', []), null)
  assert.equal(reviewerTokenGroups(undefined, ['cohort-reports']), null)
})

test('an existing full staff set is left unchanged', () => {
  assert.equal(
    reviewerTokenGroups('TA', [BANK_REVIEWER_GROUP, COHORT_REPORTS_GROUP]),
    null,
  )
})

test('the provider prefix is stripped from the Cognito username', () => {
  assert.equal(identityCenterUsername('CodePlatoonIDC_julius'), 'julius')
  assert.equal(
    identityCenterUsername('codeplatoonidc_ronellagustin@outlook.com'),
    'ronellagustin@outlook.com',
  )
  assert.equal(identityCenterUsername(undefined), '')
})
