import assert from 'node:assert/strict'
import { test } from 'node:test'
import { tutorMarkdownToHtml } from './tutorMarkdown.ts'

test('tutorMarkdownToHtml escapes raw HTML and formats emphasis', () => {
  const html = tutorMarkdownToHtml('Use **IAM** not <script>alert(1)</script>')
  assert.match(html, /<strong>IAM<\/strong>/)
  assert.match(html, /&lt;script&gt;/)
  assert.doesNotMatch(html, /<script>/)
})

test('tutorMarkdownToHtml renders lists, headings, and https links', () => {
  const html = tutorMarkdownToHtml(
    [
      '## VPC',
      '',
      '- Subnets',
      '- Route tables',
      '',
      'See [docs](https://docs.aws.amazon.com/vpc/).',
    ].join('\n'),
  )
  assert.match(html, /<h4/)
  assert.match(html, /<ul/)
  assert.match(html, /href="https:\/\/docs\.aws\.amazon\.com\/vpc\/"/)
})

test('tutorMarkdownToHtml keeps quiz choice line breaks', () => {
  const html = tutorMarkdownToHtml(
    ['Which service?', 'A) S3', 'B) EC2', 'C) IAM', 'D) VPC'].join('\n'),
  )
  assert.match(html, /A\) S3<br>B\) EC2<br>C\) IAM<br>D\) VPC/)
})
