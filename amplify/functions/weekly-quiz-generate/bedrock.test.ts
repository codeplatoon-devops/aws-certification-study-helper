import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WEEKLY_QUIZ_SYSTEM_PROMPT } from './prompt.ts'
import { converseInput, WEEKLY_QUIZ_TEMPERATURE } from './bedrock.ts'

test('weekly quiz Converse payload includes the system prompt and JSON temperature', () => {
  const input = converseInput({
    modelId: 'amazon.nova-pro-v1:0',
    prompt: 'TASK: write-questions',
    maxTokens: 4000,
  })
  assert.equal(input.system[0]?.text, WEEKLY_QUIZ_SYSTEM_PROMPT)
  assert.match(input.system[0]?.text ?? '', /Return valid JSON only/)
  assert.match(input.system[0]?.text ?? '', /fenced lesson/)
  assert.equal(input.inferenceConfig.temperature, 0.2)
  assert.equal(WEEKLY_QUIZ_TEMPERATURE, 0.2)
  assert.equal(input.inferenceConfig.maxTokens, 4000)
  assert.equal(input.messages[0]?.content[0]?.text, 'TASK: write-questions')
})
