import assert from 'node:assert/strict'
import { test } from 'node:test'
import { orderObjectives, sourceTier } from './objectiveSelect.ts'

function objective(sourceFile: string, text: string, kind = 'applied') {
  return { sourceFile, text, kind }
}

test('lessons and labs rank first, README files last', () => {
  assert.equal(sourceTier('Day1/lessons/3-tf-commands.md'), 0)
  assert.equal(sourceTier('Day3/labs/lab02-project/2-Transcribe_Lab.md'), 0)
  assert.equal(sourceTier('Day03/lab/infra/setup.md'), 0)
  assert.equal(sourceTier('Day1/assignments/1-iac_concepts.md'), 1)
  assert.equal(sourceTier('Day1/challenges/challenge01-project/challenge-1.md'), 1)
  assert.equal(sourceTier('Day1/README.md'), 2)
  assert.equal(sourceTier('Day1/lessons/README.md'), 2)
})

test('lesson objectives come before other material, and README objectives are left out', () => {
  const ordered = orderObjectives([
    objective('Day1/README.md', 'Use resource blocks'),
    objective('Day1/assignments/1-iac.md', 'Compare IaC tools'),
    objective('Day1/lessons/1-intro.md', 'Predict a plan'),
  ])
  assert.deepEqual(
    ordered.map((row) => row.sourceFile),
    ['Day1/lessons/1-intro.md', 'Day1/assignments/1-iac.md'],
  )
})

test('README objectives are used when no other file has any', () => {
  const ordered = orderObjectives([
    objective('Day1/README.md', 'Use resource blocks'),
    objective('Day1/README.md', 'Read a plan'),
    objective('Day1/lessons/1-intro.md', 'Name the command', 'recall'),
  ])
  assert.deepEqual(
    ordered.map((row) => row.text),
    ['Use resource blocks', 'Read a plan'],
  )
})

test('objectives rotate across files of the same rank', () => {
  const ordered = orderObjectives([
    objective('Day1/lessons/a.md', 'a1'),
    objective('Day1/lessons/a.md', 'a2'),
    objective('Day1/lessons/a.md', 'a3'),
    objective('Day1/lessons/b.md', 'b1'),
    objective('Day1/labs/c.md', 'c1'),
    objective('Day1/labs/c.md', 'c2'),
  ])
  assert.deepEqual(
    ordered.map((row) => row.text),
    ['a1', 'b1', 'c1', 'a2', 'c2', 'a3'],
  )
})

test('recall objectives are left out', () => {
  const ordered = orderObjectives([
    objective('Day1/lessons/a.md', 'Name the command', 'recall'),
    objective('Day1/lessons/a.md', 'Name the block', 'Simple-Recall'),
    objective('Day1/lessons/a.md', 'Predict a plan'),
  ])
  assert.deepEqual(
    ordered.map((row) => row.text),
    ['Predict a plan'],
  )
})

test('a repeated objective from the same file is kept once', () => {
  const ordered = orderObjectives([
    objective('Day1/lessons/a.md', 'Predict a plan'),
    objective('Day1/lessons/a.md', 'predict a plan'),
    objective('Day1/lessons/b.md', 'Predict a plan'),
  ])
  assert.equal(ordered.length, 2)
})
