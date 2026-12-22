import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const here = dirname(fileURLToPath(import.meta.url))

function read(rel: string): string {
  return readFileSync(resolve(here, rel), 'utf8')
}

test('Jeopardy models are closed to client CRUD', () => {
  const source = read('../../data/resource.ts')
  for (const model of [
    'JeopardyTournament',
    'JeopardyTournamentEntry',
    'JeopardySession',
    'JeopardyJoinCode',
    'JeopardyParticipant',
    'JeopardyRound',
    'JeopardySubmission',
  ]) {
    assert.match(source, new RegExp(`${model}:[\\s\\S]*?disableOperations\\(\\['queries', 'mutations', 'subscriptions'\\]\\)`))
  }
})

test('subscription uses thin JeopardyEvent and custom filter handler', () => {
  const source = read('../../data/resource.ts')
  assert.match(source, /JeopardyEvent: a\.customType/)
  assert.match(source, /onJeopardySessionEvent: a\s*\n\s*\.subscription\(\)/)
  assert.match(source, /jeopardy-subscription\.js/)
})

test('JeopardySubmission GSI is not exposed as a GraphQL query', () => {
  const source = read('../../data/resource.ts')
  assert.equal(
    source.includes('listJeopardySubmissionsByStudentRound'),
    false,
    'direct submission GSI query must not be emitted',
  )
})

test('backend wires jeopardy tables including bank review flag writes', () => {
  const backend = read('../../backend.ts')
  assert.match(backend, /jeopardySessionTable\.grantReadWriteData/)
  assert.match(backend, /jeopardyTournamentTable\.grantReadWriteData/)
  assert.match(backend, /bankTable\.grantReadWriteData\(jeopardyLambda\)/)
  assert.match(backend, /profileTable\.grantReadData\(jeopardyLambda\)/)
  assert.match(backend, /STUDENT_PROFILE_TABLE_NAME/)
})