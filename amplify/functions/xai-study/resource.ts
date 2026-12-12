import { defineFunction } from '@aws-amplify/backend'
import { FOXTROT_GROK_PROFILE_ARN } from './chatProfile.ts'

/**
 * Study AI Lambda — Bedrock chat (default) + Titan embeddings.
 * No XAI_API_KEY in Code Platoon / Foxtrot deployments.
 */
export const xaiStudy = defineFunction({
  name: 'xai-study',
  entry: './handler.ts',
  // Verified vignette packs: generate + verify (+ retries) per scenario.
  timeoutSeconds: 180,
  // Holds the RAG index in memory when AI mode is used.
  memoryMB: 1536,
  environment: {
    CHAT_PROVIDER: 'bedrock',
    CHAT_MODEL: FOXTROT_GROK_PROFILE_ARN,
    EMBEDDING_PROVIDER: 'bedrock',
    EMBEDDING_MODEL: 'amazon.titan-embed-text-v2:0',
    BEDROCK_REGION: 'us-east-1',
  },
})
