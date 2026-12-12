import assert from 'node:assert/strict'
import { test } from 'node:test'
import { callXai } from './handler.ts'
import { resolveChatConfig } from './callChatModel.ts'

test('resolveChatConfig defaults to bedrock Grok inference profile', () => {
  const prev = {
    CHAT_PROVIDER: process.env.CHAT_PROVIDER,
    CHAT_MODEL: process.env.CHAT_MODEL,
  }
  delete process.env.CHAT_PROVIDER
  delete process.env.CHAT_MODEL
  try {
    const cfg = resolveChatConfig()
    assert.equal(cfg.provider, 'bedrock')
    assert.equal(
      cfg.model,
      'arn:aws:bedrock:us-east-1:388691194728:application-inference-profile/a0ttekhjs0a6',
    )
  } finally {
    if (prev.CHAT_PROVIDER === undefined) delete process.env.CHAT_PROVIDER
    else process.env.CHAT_PROVIDER = prev.CHAT_PROVIDER
    if (prev.CHAT_MODEL === undefined) delete process.env.CHAT_MODEL
    else process.env.CHAT_MODEL = prev.CHAT_MODEL
  }
})

test('callXai xai provider aborts when the response body stalls after headers', async () => {
  process.env.CHAT_PROVIDER = 'xai'
  process.env.XAI_API_KEY = 'test-key'
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"choices":'))
        init?.signal?.addEventListener('abort', () =>
          controller.error(new DOMException('aborted', 'AbortError')),
        )
      },
    })
    return new Response(body, { status: 200 })
  }) as typeof fetch
  try {
    const started = Date.now()
    await assert.rejects(callXai('s', 'u', 0, 1000), /timed out/)
    assert.ok(Date.now() - started < 3000)
  } finally {
    globalThis.fetch = realFetch
    delete process.env.CHAT_PROVIDER
  }
})

test('callXai xai provider surfaces HTTP errors', async () => {
  process.env.CHAT_PROVIDER = 'xai'
  process.env.XAI_API_KEY = 'test-key'
  const realFetch = globalThis.fetch
  globalThis.fetch = (async () =>
    new Response('unauthorized', { status: 401 })) as typeof fetch
  try {
    await assert.rejects(callXai('s', 'u'), (err: Error) => {
      assert.match(err.message, /401/)
      return true
    })
  } finally {
    globalThis.fetch = realFetch
    delete process.env.CHAT_PROVIDER
  }
})
