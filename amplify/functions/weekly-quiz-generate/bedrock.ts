import { ConverseCommand } from '@aws-sdk/client-bedrock-runtime'
import { getBedrockClient } from '../shared/bedrockClient.ts'
import { WEEKLY_QUIZ_MODEL_ID } from '../../../shared/weeklyQuiz/constants.ts'

export async function converseText(prompt: string): Promise<{ text: string; tokens: number }> {
  const region = process.env.BEDROCK_REGION?.trim() || 'us-east-1'
  const modelId = process.env.WEEKLY_QUIZ_MODEL?.trim() || WEEKLY_QUIZ_MODEL_ID
  const client = await getBedrockClient(region)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 45_000)
  try {
    const response = await client.send(
      new ConverseCommand({
        modelId,
        messages: [{ role: 'user', content: [{ text: prompt }] }],
        inferenceConfig: { maxTokens: 2500, temperature: 0.3 },
      }),
      { abortSignal: controller.signal },
    )
    const text = response.output?.message?.content?.find((block) => 'text' in block)?.text ?? ''
    const tokens =
      (response.usage?.inputTokens ?? 0) + (response.usage?.outputTokens ?? 0)
    return { text, tokens }
  } finally {
    clearTimeout(timer)
  }
}
