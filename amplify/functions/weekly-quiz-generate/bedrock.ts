import { ConverseCommand } from '@aws-sdk/client-bedrock-runtime'
import { getBedrockClient } from '../shared/bedrockClient.ts'
import { WEEKLY_QUIZ_MODEL_ID } from '../../../shared/weeklyQuiz/constants.ts'
import { WEEKLY_QUIZ_SYSTEM_PROMPT } from './prompt.ts'

export const WEEKLY_QUIZ_TEMPERATURE = 0.2

export function converseInput(input: {
  modelId: string
  prompt: string
  system?: string
  maxTokens: number
}) {
  return {
    modelId: input.modelId,
    system: [{ text: input.system?.trim() || WEEKLY_QUIZ_SYSTEM_PROMPT }],
    messages: [{ role: 'user' as const, content: [{ text: input.prompt }] }],
    inferenceConfig: { maxTokens: input.maxTokens, temperature: WEEKLY_QUIZ_TEMPERATURE },
  }
}

export async function converseText(
  prompt: string,
  system = WEEKLY_QUIZ_SYSTEM_PROMPT,
  maxTokens = 8000,
): Promise<{ text: string; tokens: number; inputTokens: number; outputTokens: number }> {
  const region = process.env.BEDROCK_REGION?.trim() || 'us-east-1'
  const modelId = process.env.WEEKLY_QUIZ_MODEL?.trim() || WEEKLY_QUIZ_MODEL_ID
  const client = await getBedrockClient(region)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 120_000)
  try {
    const response = await client.send(
      new ConverseCommand(converseInput({ modelId, prompt, system, maxTokens })),
      { abortSignal: controller.signal },
    )
    const text = response.output?.message?.content?.find((block) => 'text' in block)?.text ?? ''
    const inputTokens = response.usage?.inputTokens ?? 0
    const outputTokens = response.usage?.outputTokens ?? 0
    return { text, tokens: inputTokens + outputTokens, inputTokens, outputTokens }
  } finally {
    clearTimeout(timer)
  }
}
