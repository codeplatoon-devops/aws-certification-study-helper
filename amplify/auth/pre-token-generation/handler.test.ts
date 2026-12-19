import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BANK_REVIEWER_GROUP } from '../../../shared/bankReview.ts'
import { COHORT_REPORTS_GROUP } from '../../../shared/cohortReport.ts'
import { applyReviewerGroups } from './handler.ts'

function eventFor(email: string | undefined, username: string, groups: string[] = []) {
  return {
    userName: username,
    request: {
      userAttributes: email === undefined ? {} : { email },
      groupConfiguration: { groupsToOverride: groups },
    },
    response: {},
  }
}

function recordMetrics() {
  const emitted: Array<[string, number]> = []
  return { emitted, metric: (name: string, value: number) => emitted.push([name, value]) }
}

test('a Student user type does not change the token', async () => {
  const event = eventFor('student@example.com', 'CodePlatoonIDC_student', ['cohort-reports'])
  const { metric } = recordMetrics()
  const result = await applyReviewerGroups(event, async () => 'Student', metric)
  assert.equal(result.response.claimsAndScopeOverrideDetails, undefined)
  assert.deepEqual(result.request.groupConfiguration?.groupsToOverride, ['cohort-reports'])
})

test('a Student still holding a staff group emits the StaffGroupOnStudent canary', async () => {
  const event = eventFor('student@example.com', 'CodePlatoonIDC_student', [BANK_REVIEWER_GROUP])
  const { emitted, metric } = recordMetrics()
  await applyReviewerGroups(event, async () => 'Student', metric)
  assert.deepEqual(emitted, [['StaffGroupOnStudent', 1]])
})

test('a Student with no staff group emits nothing', async () => {
  const event = eventFor('student@example.com', 'CodePlatoonIDC_student')
  const { emitted, metric } = recordMetrics()
  await applyReviewerGroups(event, async () => 'Student', metric)
  assert.deepEqual(emitted, [])
})

test('a TA user type adds bank-reviewers on the access token and the ID token', async () => {
  const event = eventFor('bigessfour@gmail.com', 'CodePlatoonIDC_steve', ['cohort-reports'])
  const result = await applyReviewerGroups(event, async () => 'TA')
  const details = result.response.claimsAndScopeOverrideDetails
  const access = details?.accessTokenGeneration.groupOverrideDetails.groupsToOverride
  const id = details?.idTokenGeneration.groupOverrideDetails.groupsToOverride
  assert.deepEqual(access, ['cohort-reports', BANK_REVIEWER_GROUP])
  assert.deepEqual(id, ['cohort-reports', BANK_REVIEWER_GROUP])
  assert.notEqual(access, id)
  access?.push('mutated')
  assert.deepEqual(id, ['cohort-reports', BANK_REVIEWER_GROUP])
})

test('an Instructor user type gets both staff groups, same as a TA', async () => {
  const event = eventFor('jdcbautista@gmail.com', 'CodePlatoonIDC_julius')
  const result = await applyReviewerGroups(event, async () => 'Instructor')
  const access =
    result.response.claimsAndScopeOverrideDetails?.accessTokenGeneration.groupOverrideDetails
      .groupsToOverride
  assert.deepEqual(access, [BANK_REVIEWER_GROUP, COHORT_REPORTS_GROUP])
})

test('a directory failure leaves the token unchanged', async () => {
  const event = eventFor('kimberlynbranch@gmail.com', 'CodePlatoonIDC_kim')
  const { emitted, metric } = recordMetrics()
  const result = await applyReviewerGroups(
    event,
    async () => {
      throw new Error('identity store unavailable')
    },
    metric,
  )
  assert.equal(result.response.claimsAndScopeOverrideDetails, undefined)
  assert.deepEqual(emitted, [['DirectoryLookupFailed', 1]])
})

test('handler ignores a Lambda context second argument', async () => {
  const { handler } = await import('./handler.ts')
  const event = eventFor('student@example.com', 'CodePlatoonIDC_student')
  const fakeContext = { callbackWaitsForEmptyEventLoop: true, getRemainingTimeInMillis: () => 1 }
  const result = await (
    handler as (e: typeof event, c?: unknown) => Promise<typeof event & {
      response: { claimsAndScopeOverrideDetails?: unknown }
    }>
  )(event, fakeContext)
  assert.equal(result.response.claimsAndScopeOverrideDetails, undefined)
})
