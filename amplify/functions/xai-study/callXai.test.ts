import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveChatConfig } from './callChatModel.ts'

test('resolveChatConfig defaults to bedrock Grok inference profile', () => {
  const prev = {
    CHAT_MODEL: process.env.CHAT_MODEL,
  }
  delete process.env.CHAT_MODEL
  try {
    const cfg = resolveChatConfig()
    assert.equal(
      cfg.model,
      'arn:aws:bedrock:us-east-1:388691194728:application-inference-profile/a0ttekhjs0a6',
    )
  } finally {
    if (prev.CHAT_MODEL === undefined) delete process.env.CHAT_MODEL
    else process.env.CHAT_MODEL = prev.CHAT_MODEL
  }
})
