import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fencedParts } from './fencedText.ts'

test('text without a code fence is one text part', () => {
  assert.deepEqual(fencedParts('What does the next plan show?'), [
    { code: false, text: 'What does the next plan show?' },
  ])
})

test('a fenced block becomes a code part without its fence lines or language tag', () => {
  const stem = [
    'You apply this configuration:',
    '```hcl',
    'resource "aws_s3_bucket" "logs" {',
    '  bucket = "team-logs"',
    '}',
    '```',
    'What does the next plan show?',
  ].join('\n')
  assert.deepEqual(fencedParts(stem), [
    { code: false, text: 'You apply this configuration:' },
    { code: true, text: 'resource "aws_s3_bucket" "logs" {\n  bucket = "team-logs"\n}' },
    { code: false, text: 'What does the next plan show?' },
  ])
})

test('line breaks in plain text are kept', () => {
  assert.deepEqual(fencedParts('The apply fails.\nThe state file is unchanged.'), [
    { code: false, text: 'The apply fails.\nThe state file is unchanged.' },
  ])
})

test('blank lines next to a block are dropped', () => {
  assert.deepEqual(fencedParts('Before\n\n```\nterraform plan\n```\n\nAfter'), [
    { code: false, text: 'Before' },
    { code: true, text: 'terraform plan' },
    { code: false, text: 'After' },
  ])
})

test('a stem can hold more than one block', () => {
  const parts = fencedParts('One:\n```\na = 1\n```\nTwo:\n```\nb = 2\n```\nWhich wins?')
  assert.deepEqual(
    parts.map((part) => part.code),
    [false, true, false, true, false],
  )
  assert.equal(parts[3]?.text, 'b = 2')
})

test('a fence that is never closed makes the rest of the text code', () => {
  assert.deepEqual(fencedParts('You run:\n```bash\nterraform plan\nterraform apply'), [
    { code: false, text: 'You run:' },
    { code: true, text: 'terraform plan\nterraform apply' },
  ])
})

test('backticks that share a line with other text are left as written', () => {
  const stem = 'You run ```terraform plan``` and then `terraform apply`. What changes?'
  assert.deepEqual(fencedParts(stem), [{ code: false, text: stem }])
})

test('Windows line endings are read the same way', () => {
  assert.deepEqual(fencedParts('Run:\r\n```\r\nterraform plan\r\n```'), [
    { code: false, text: 'Run:' },
    { code: true, text: 'terraform plan' },
  ])
})

test('empty text has no parts', () => {
  assert.deepEqual(fencedParts(''), [])
  assert.deepEqual(fencedParts('```\n```'), [])
})
