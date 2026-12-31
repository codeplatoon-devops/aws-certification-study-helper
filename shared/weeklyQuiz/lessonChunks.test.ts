import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chunkLesson, dayCandidateQuota, fenceLesson } from './lessonChunks.ts'

test('day quota spreads 20 candidates across the week', () => {
  assert.equal(dayCandidateQuota(5), 4)
  assert.equal(dayCandidateQuota(4), 5)
  assert.equal(dayCandidateQuota(1), 20)
})

test('a long lesson is chunked instead of truncated', () => {
  const text = `# Intro\n${'alpha '.repeat(2000)}\n## Later\nkeep this later section`
  const chunks = chunkLesson('Day1/lessons/intro.md', text, 400)
  assert.ok(chunks.length > 1)
  assert.equal(chunks.some((chunk) => chunk.text.includes('keep this later section')), true)
})

test('lesson text is fenced with its source file', () => {
  assert.match(fenceLesson('Day1/lessons/intro.md', 'Plan output'), /file="Day1\/lessons\/intro.md"/)
})
