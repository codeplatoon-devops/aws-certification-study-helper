import assert from 'node:assert/strict'
import { test } from 'node:test'
import { quoteInText, quoteSpan } from './sourceQuote.ts'

const lesson = `## Replacing resources

Run **\`terraform plan\`** before every apply.
It shows a replacement when a
force-new attribute changes.

- See the [state file](./state.md) before you apply.
- The aws_s3_object resource uploads one file.

Don\u2019t edit the state file by hand.

\`\`\`hcl
variable "aws_region" {
  type    = string
  default = "us-east-1"
}
\`\`\`
`

test('a quote copied from the lesson is found', () => {
  assert.equal(quoteInText('The aws_s3_object resource uploads one file.', lesson), true)
})

test('a paraphrase is not found', () => {
  assert.equal(quoteInText('Terraform plan reveals replacements for force-new changes.', lesson), false)
})

test('case, Markdown marks, and line breaks do not matter', () => {
  assert.equal(
    quoteInText(
      'run terraform plan before every apply. It shows a replacement when a force-new attribute changes.',
      lesson,
    ),
    true,
  )
})

test('list markers and link targets are ignored', () => {
  assert.equal(quoteInText('See the state file before you apply.', lesson), true)
})

test('wrapping quotation marks and a trailing period are ignored', () => {
  assert.equal(quoteInText('"Run terraform plan before every apply"', lesson), true)
  assert.equal(quoteInText('See the state file before you apply...', lesson), true)
})

test('straight and curly apostrophes match', () => {
  assert.equal(quoteInText("Don't edit the state file by hand.", lesson), true)
})

test('underscores in identifiers must match', () => {
  assert.equal(quoteInText('The aws s3 object resource uploads one file.', lesson), false)
})

test('a quote too short to identify a passage is not accepted', () => {
  assert.equal(quoteInText('the state file', lesson), false)
  assert.equal(quoteInText('', lesson), false)
})

test('spacing and punctuation inside copied code do not matter', () => {
  assert.equal(
    quoteInText('variable "aws_region" {  type = string  default = "us-east-1"}', lesson),
    true,
  )
})

test('code fence markers are ignored', () => {
  assert.equal(
    quoteInText('```hcl\nvariable "aws_region" {\n  type    = string\n```', lesson),
    true,
  )
  assert.equal(quoteInText('```hcl variable "aws_region" { type = string ```', lesson), true)
})

test('a quote that joins two separate passages is not found', () => {
  assert.equal(
    quoteInText(
      'Run terraform plan before every apply. The aws_s3_object resource uploads one file.',
      lesson,
    ),
    false,
  )
})

test('a quote must start and end on whole words', () => {
  assert.equal(quoteInText('form plan before every apply', lesson), false)
  assert.equal(quoteInText('terraform plan before every app', lesson), false)
})

test('line breaks the model wrote as a backslash and the letter n still separate words', () => {
  assert.equal(
    quoteInText('```hcl\\nvariable "aws_region" {\\n  type    = string\\n```', lesson),
    true,
  )
})

test('the passage returned is the lesson text, not the copy the model sent', () => {
  assert.equal(
    quoteSpan(
      'run TERRAFORM plan before every apply. it shows a replacement when a force-new attribute changes',
      lesson,
    ),
    'Run **`terraform plan`** before every apply.\nIt shows a replacement when a\nforce-new attribute changes.',
  )
})

test('the passage keeps the list marker, indentation, and closing marks of its lines', () => {
  assert.equal(
    quoteSpan('See the state file before you apply', lesson),
    '- See the [state file](./state.md) before you apply.',
  )
  assert.equal(
    quoteSpan('type = string default = "us-east-1"', lesson),
    '  type    = string\n  default = "us-east-1"',
  )
})

test('a passage that starts and ends inside a line is cut at its own words', () => {
  assert.equal(
    quoteSpan('before every apply. It shows a replacement', lesson),
    'before every apply.\nIt shows a replacement',
  )
})

test('a passage that ends on a link label keeps the whole link', () => {
  assert.equal(quoteSpan('See the state file', lesson), '- See the [state file](./state.md)')
})

test('a quote that is not in the lesson has no passage', () => {
  assert.equal(quoteSpan('Terraform plan reveals replacements for force-new changes.', lesson), null)
  assert.equal(quoteSpan('the state file', lesson), null)
})
