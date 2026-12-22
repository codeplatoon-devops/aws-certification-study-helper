import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compareHeatPlayers, pickQualifiersPerRoom } from './tournamentQualifiers.ts'

test('pickQualifiersPerRoom sorts by score then accuracy', () => {
  const qualifiers = pickQualifiersPerRoom(
    [
      {
        studentSub: 'a',
        heatScore: 100,
        heatAnswered: 10,
        heatCorrect: 5,
        displayName: 'A',
      },
      {
        studentSub: 'b',
        heatScore: 200,
        heatAnswered: 10,
        heatCorrect: 4,
        displayName: 'B',
      },
      {
        studentSub: 'c',
        heatScore: 200,
        heatAnswered: 10,
        heatCorrect: 8,
        displayName: 'C',
      },
    ],
    2,
  )
  assert.deepEqual(qualifiers.sort(), ['b', 'c'].sort())
})

test('pickQualifiersPerRoom includes accuracy ties at cutoff', () => {
  const qualifiers = pickQualifiersPerRoom(
    [
      {
        studentSub: 'a',
        heatScore: 100,
        heatAnswered: 2,
        heatCorrect: 2,
        displayName: 'A',
      },
      {
        studentSub: 'b',
        heatScore: 50,
        heatAnswered: 2,
        heatCorrect: 1,
        displayName: 'B',
      },
      {
        studentSub: 'c',
        heatScore: 50,
        heatAnswered: 2,
        heatCorrect: 1,
        displayName: 'C',
      },
    ],
    2,
  )
  assert.deepEqual(qualifiers.sort(), ['a', 'b', 'c'].sort())
})

test('compareHeatPlayers is transitive on display name', () => {
  const a = {
    studentSub: 'a',
    heatScore: 10,
    heatAnswered: 1,
    heatCorrect: 1,
    displayName: 'Zed',
  }
  const b = {
    studentSub: 'b',
    heatScore: 10,
    heatAnswered: 1,
    heatCorrect: 1,
    displayName: 'Amy',
  }
  assert.ok(compareHeatPlayers(b, a) < 0)
})