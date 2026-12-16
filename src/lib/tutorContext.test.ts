import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { joinTutorContext, studentFocusBlock } from './tutorContext.ts'
import {
  emptyMaterialsNote,
  TUTOR_BANK_RULE,
  validatedBankNotice,
} from '../../shared/tutorBankNotice.ts'

test('the course context points at personalization without repeating it', () => {
  const summary = `score ${'9'.repeat(3000)}`
  const focus = studentFocusBlock('src-3')
  const context = joinTutorContext(focus, [
    '### Tool: search_course_materials\nA VPC is a network.',
  ])
  assert.equal(context.includes(summary), false)
  assert.equal(focus.includes(summary), false)
  assert.match(context, /\[src-3\]/)
  assert.match(context, /personalization block/)
  assert.match(context, /A VPC is a network/)
})

test('an empty Materials page is not a missing practice bank', () => {
  const notice = validatedBankNotice()
  const empty = emptyMaterialsNote()
  assert.match(notice, /Practice page/)
  assert.match(notice, /does not mean the practice bank is missing/)
  assert.match(notice, /Do not tell the student to upload the question repository/)
  assert.match(empty, /official AWS documentation excerpts/i)
  assert.match(empty, /Practice page/)
  assert.equal(empty.includes('No ready course materials'), false)
  assert.match(TUTOR_BANK_RULE, /personal notes/)
})

test('an empty profile does not invent a personalization source', () => {
  const focus = studentFocusBlock(null)
  assert.match(focus, /No profile check-ins yet/)
  assert.equal(focus.includes('src-'), false)
})

test('tutor tools do not paste the summary into the course context', () => {
  const src = readFileSync(new URL('./tutorTools.ts', import.meta.url), 'utf8')
  assert.equal(src.includes('${studentContext}'), false)
})
