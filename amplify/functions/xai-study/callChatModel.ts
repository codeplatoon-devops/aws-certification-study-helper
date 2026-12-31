/**
 * Chat completion adapter for the study Lambda.
 *
 * Production (Code Platoon): Amazon Bedrock Converse API + IAM on the
 * Lambda role. CHAT_MODEL is the tagged application inference profile.
 * maxTokens is always set.
 */

import { getBedrockClient } from './bedrockClient.ts'
import { FOXTROT_GROK_PROFILE_ARN } from './chatProfile.ts'

export function resolveChatConfig(): {
  model: string
  region: string
} {
  const region =
    process.env.BEDROCK_REGION || process.env.AWS_REGION || 'us-east-1'
  return {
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

  const result = await client.send(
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
    { abortSignal: signal },
  )

  const parts = result.output?.message?.content ?? []
  const text = parts
    .map((p) => ('text' in p && p.text ? p.text : ''))
    .join('')
    .trim()
  if (!text) throw new Error('bedrock returned an empty response')
  return text
}

type ChatModelFn = (
  system: string,
  user: string,
  temperature?: number,
  timeoutMs?: number,
) => Promise<string>

let chatModelForTests: ChatModelFn | null = null

/** Tests install a stub so generatePracticeTest does not call Bedrock. */
export function installChatModelForTests(next: ChatModelFn | null): void {
  chatModelForTests = next
}

export async function callChatModel(
  system: string,
  user: string,
  temperature = 0.3,
  timeoutMs = 26_000,
): Promise<string> {
  if (chatModelForTests) {
    return chatModelForTests(system, user, temperature, timeoutMs)
  }
  const { model, region } = resolveChatConfig()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), Math.max(1000, timeoutMs))
  try {
    return await callBedrockConverse(
      system,
      user,
      model,
      region,
      temperature,
      controller.signal,
    )
  } catch (err) {
    if (controller.signal.aborted) throw new Error('bedrock chat timed out')
    throw err
  } finally {
    clearTimeout(timer)
  }
}
