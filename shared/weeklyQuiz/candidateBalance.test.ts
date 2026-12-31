import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  duplicateRejectIds,
  nearDuplicate,
  recallRejectIds,
  surplusRecallRejectIds,
  weekGenerationReady,
} from './candidateBalance.ts'

const base = {
  day: 'Day1',
  flags: [] as string[],
  status: 'draft',
}

test('near-duplicate stems are rejected', () => {
  assert.equal(
    nearDuplicate(
      'A plan wants to replace a subnet. What is the first check?',
      'A plan wants to replace a subnet. What is the first check?',
    ),
    true,
  )
  const reject = duplicateRejectIds([
    { ...base, id: 'a', prompt: 'A plan wants to replace a subnet. What is the first check?' },
    { ...base, id: 'b', prompt: 'A plan wants to replace a subnet. What is the first check?' },
  ])
  assert.deepEqual(reject, ['b'])
})

test('simple recall stays at or under 20 percent', () => {
  const questions = [
    { ...base, id: '1', prompt: 'one applied question about plans', flags: [] },
    { ...base, id: '2', prompt: 'two applied question about state', flags: [] },
    { ...base, id: '3', prompt: 'three applied question about vars', flags: [] },
    { ...base, id: '4', prompt: 'four applied question about mods', flags: [] },
    { ...base, id: '5', prompt: 'five recall question about terms', flags: ['simple-recall'] },
    { ...base, id: '6', prompt: 'six recall question about names', flags: ['simple-recall'] },
  ]
  assert.deepEqual(recallRejectIds(questions), ['6'])
})

test('recall cap still holds after extra recall items are dropped', () => {
  const questions = Array.from({ length: 20 }, (_, index) => ({
    ...base,
    id: String(index + 1),
    day: index < 4 ? 'Day4AM' : 'Day1',
    prompt: `question number ${index + 1} about terraform behavior`,
    flags: index < 8 ? ['simple-recall'] : [],
  }))
  const reject = recallRejectIds(questions)
  const kept = questions.filter((question) => !reject.includes(question.id))
  const recall = kept.filter((question) => question.flags.includes('simple-recall'))
  assert.ok(recall.length <= Math.floor(kept.length * 0.2))
})

test('same-choice stems that only swap the resource name are duplicates', () => {
  const options = [
    { text: 'Use a resource block to create a new security group.' },
    { text: 'Use a data source to read the existing security group.' },
    { text: 'Import the security group into your Terraform state.' },
    { text: 'Use a module to encapsulate the security group configuration.' },
  ]
  const swapped = [
    { text: 'Use a resource block to create a new VPC.' },
    { text: 'Use a data source to read the existing VPC.' },
    { text: 'Import the VPC into your Terraform state.' },
    { text: 'Use a module to encapsulate the VPC configuration.' },
  ]
  assert.equal(
    nearDuplicate(
      'You need to reference an existing security group in your Terraform configuration without taking ownership. Which approach should you use?',
      'You need to reference an existing VPC in your Terraform configuration without taking ownership. Which approach should you use?',
      options,
      swapped,
    ),
    true,
  )
  const reject = duplicateRejectIds([
    {
      ...base,
      id: 'sg',
      prompt:
        'You need to reference an existing security group in your Terraform configuration without taking ownership. Which approach should you use?',
      options,
    },
    {
      ...base,
      id: 'vpc',
      prompt:
        'You need to reference an existing VPC in your Terraform configuration without taking ownership. Which approach should you use?',
      options: swapped,
    },
  ])
  assert.deepEqual(reject, ['vpc'])
})

test('leftover simple-recall items drop when 12 applied questions already exist', () => {
  const questions = [
    ...Array.from({ length: 12 }, (_, index) => ({
      ...base,
      id: `applied-${index}`,
      prompt: `applied question number ${index} about terraform plans`,
    })),
    { ...base, id: 'recall-1', prompt: 'which command lists state', flags: ['simple-recall'] },
  ]
  assert.deepEqual(surplusRecallRejectIds(questions), ['recall-1'])
})

test('a draft that repeats an approved question is the one rejected, whichever comes first', () => {
  const stem = 'A plan wants to replace a subnet. What is the first check?'
  const reject = duplicateRejectIds([
    { ...base, id: 'draft', prompt: stem },
    { ...base, id: 'approved', prompt: stem, status: 'approved' },
  ])
  assert.deepEqual(reject, ['draft'])
})

test('the recall cap never rejects an approved question', () => {
  const questions = [
    { ...base, id: '1', prompt: 'one applied question about plans' },
    { ...base, id: '2', prompt: 'two applied question about state' },
    { ...base, id: '3', prompt: 'three applied question about vars' },
    { ...base, id: '4', prompt: 'four applied question about mods' },
    { ...base, id: '5', prompt: 'five recall question about terms', flags: ['simple-recall'] },
    {
      ...base,
      id: '6',
      prompt: 'six recall question about names',
      flags: ['simple-recall'],
      status: 'approved',
    },
  ]
  assert.deepEqual(recallRejectIds(questions), ['5'])
  assert.deepEqual(
    recallRejectIds(questions.map((question) => ({ ...question, status: 'approved' }))),
    [],
  )
})

test('surplus recall never rejects an approved question', () => {
  const questions = [
    ...Array.from({ length: 12 }, (_, index) => ({
      ...base,
      id: `applied-${index}`,
      prompt: `applied question number ${index} about terraform plans`,
    })),
    { ...base, id: 'recall-draft', prompt: 'which command lists state', flags: ['simple-recall'] },
    {
      ...base,
      id: 'recall-approved',
      prompt: 'which command shows a plan',
      flags: ['simple-recall'],
      status: 'approved',
    },
  ]
  assert.deepEqual(surplusRecallRejectIds(questions), ['recall-draft'])
})

test('a week is not ready when recall exceeds 20 percent', () => {
  const result = weekGenerationReady({
    daysWithFiles: ['Day1'],
    questions: [
      ...Array.from({ length: 10 }, (_, index) => ({
        ...base,
        id: `applied-${index}`,
        prompt: `Applied question number ${index} about terraform plans`,
      })),
      { ...base, id: 'recall-1', prompt: 'which command lists state', flags: ['simple-recall'] },
      { ...base, id: 'recall-2', prompt: 'which command shows plan', flags: ['simple-recall'] },
      { ...base, id: 'recall-3', prompt: 'which command runs apply', flags: ['simple-recall'] },
    ],
  })
  assert.equal(result.ok, false)
})

test('a week is not ready when a day produced nothing', () => {
  const result = weekGenerationReady({
    daysWithFiles: ['Day1', 'Day2'],
    questions: Array.from({ length: 12 }, (_, index) => ({
      ...base,
      id: String(index),
      prompt: `Applied question number ${index} about terraform plans`,
    })),
  })
  assert.equal(result.ok, false)
})
