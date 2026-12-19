/**
 * Chat completion adapter for the study Lambda.
 *
 * Production (Code Platoon): Amazon Bedrock Converse API + IAM on the
 * Lambda role. Default model is the tagged application inference profile
 * (CHAT_MODEL). maxTokens is always set.
 *
 * Escape hatch: CHAT_PROVIDER=xai uses api.x.ai + XAI_API_KEY (not for
 * Foxtrot). That path sends response_format json_object. Bedrock asks for
 * JSON in the system prompt; callers still run parseJsonObject.
 */

import { getBedrockClient } from './bedrockClient.ts'
import { FOXTROT_GROK_PROFILE_ARN } from './chatProfile.ts'

export type ChatProvider = 'bedrock' | 'xai'

function redactKey(text: string): string {
  return text
    .replace(/(Bearer\s+)[A-Za-z0-9._\-]+/gi, '$1[REDACTED]')
    .replace(/xai-[A-Za-z0-9_-]+/g, 'xai-[REDACTED]')
}

export function resolveChatConfig(): {
  provider: ChatProvider
  model: string
  region: string
} {
  const raw = (process.env.CHAT_PROVIDER || 'bedrock').toLowerCase()
  const provider: ChatProvider = raw === 'xai' ? 'xai' : 'bedrock'
  const region =
    process.env.BEDROCK_REGION || process.env.AWS_REGION || 'us-east-1'
  if (provider === 'xai') {
    return {
      provider: 'xai',
      model: process.env.XAI_MODEL || process.env.CHAT_MODEL || 'grok-3-mini',
      region,
    }
  }
  return {
    provider: 'bedrock',
    model: process.env.CHAT_MODEL || FOXTROT_GROK_PROFILE_ARN,
    region,
  }
}

async function callBedrockConverse(
  system: string,
  user: string,
  model: string,
  region: string,
  _temperature: number,
  signal: AbortSignal,
): Promise<string> {
  const { ConverseCommand } = await import('@aws-sdk/client-bedrock-runtime')
  const client = await getBedrockClient(region)

  // Abort via race — SDK client does not take AbortSignal on all versions.
  const invoke = client.send(
    new ConverseCommand({
      modelId: model,
      system: [{ text: `${system}\n\nRespond with valid JSON only.` }],
      messages: [{ role: 'user', content: [{ text: user }] }],
      inferenceConfig: {
        // Grok 4.7 rejects the temperature field on Converse.
        // Cap tokens so cohort quizzes do not silently reserve huge quota.
        maxTokens: 4096,
      },
    }),
  )

  const result = await Promise.race([
    invoke,
    new Promise<never>((_, reject) => {
      signal.addEventListener(
        'abort',
        () => reject(new Error('bedrock chat timed out')),
        { once: true },
      )
    }),
  ])

  const parts = result.output?.message?.content ?? []
  const text = parts
    .map((p) => ('text' in p && p.text ? p.text : ''))
    .join('')
    .trim()
  if (!text) throw new Error('bedrock returned an empty response')
  return text
}

async function callXaiHttp(
  system: string,
  user: string,
  model: string,
  temperature: number,
  signal: AbortSignal,
): Promise<string> {
  const apiKey = process.env.XAI_API_KEY
  if (!apiKey) {
    throw new Error('XAI_API_KEY is not configured (CHAT_PROVIDER=xai)')
  }
  const response = await fetch('https://api.x.ai/v1/chat/completions', {
    signal,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
  })
  const text = await response.text()
  if (!response.ok) {
    throw new Error(
      `xai chat failed (${response.status}): ${redactKey(text).slice(0, 400)}`,
    )
  }
  const payload = JSON.parse(text) as {
    choices?: Array<{ message?: { content?: string } }>
  }
  const content = payload.choices?.[0]?.message?.content
  if (!content) throw new Error('xai returned an empty response')
  return content
}

export async function callChatModel(
  system: string,
  user: string,
  temperature = 0.3,
  timeoutMs = 26_000,
): Promise<string> {
  const { provider, model, region } = resolveChatConfig()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), Math.max(1000, timeoutMs))
  try {
    if (provider === 'bedrock') {
      return await callBedrockConverse(
        system,
        user,
        model,
        region,
        temperature,
        controller.signal,
      )
    }
    return await callXaiHttp(
      system,
      user,
      model,
      temperature,
      controller.signal,
    )
  } catch (err) {
    if (controller.signal.aborted) throw new Error(`${provider} chat timed out`)
    throw err
  } finally {
    clearTimeout(timer)
  }
}
