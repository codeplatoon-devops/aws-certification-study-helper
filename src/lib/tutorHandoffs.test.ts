import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  pickTutorHandoffTopic,
  tutorHandoffsForTopic,
} from './tutorHandoffs.ts'

test('pickTutorHandoffTopic prefers cited topics', () => {
  assert.equal(
    pickTutorHandoffTopic({
      citedTopics: ['Amazon VPC'],
      scopeHint: 'IAM',
    }),
    'Amazon VPC',
  )
})

test('weak-topics mode takes the first listed focus area', () => {
  assert.equal(
    pickTutorHandoffTopic({
      modeId: 'weak_topics',
      weakTopics: 'IAM; VPC peering',
    }),
    'IAM',
  )
})

test('tutorHandoffsForTopic builds Practice and Flashcards links', () => {
  const links = tutorHandoffsForTopic('Amazon VPC')
  assert.equal(links.topic, 'Amazon VPC')
  assert.equal(
    links.practiceHref,
    '/practice?scope=Amazon%20VPC&source=tutor&count=5',
  )
  assert.equal(
    links.flashcardsHref,
    '/flashcards?topic=Amazon%20VPC&source=tutor',
  )
})

test('walk_miss uses scopeHint from explain seed when citations are empty', () => {
  assert.equal(
    pickTutorHandoffTopic({
      modeId: 'walk_miss',
      scopeHint: 'Domain 2: Security',
      weakTopics: 'IAM; VPC',
      citedTopics: [],
    }),
    'Domain 2: Security',
  )
})
