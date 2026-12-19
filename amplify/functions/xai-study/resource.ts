import { defineFunction } from '@aws-amplify/backend'
import {
  powertoolsEnv,
  studyFunctionDefaults,
} from '../shared/functionDefaults'

/**
 * Tutor chat model. Grok 4.7 on Bedrock took 19-40 seconds per reply on
 * 2026-12-17 and the AppSync Lambda deadline is about 26 seconds, so every
 * tutor message timed out. Nova Pro answers in about a second. To go back,
 * set CHAT_MODEL to FOXTROT_GROK_PROFILE_ARN (chatProfile.ts) once Grok
 * latency allows it.
 */
export const TUTOR_CHAT_MODEL = 'amazon.nova-pro-v1:0'

/**
 * Study AI Lambda — Bedrock chat (default) + Titan embeddings.
 * Chat uses the Lambda role. No personal API key.
 */
export const xaiStudy = defineFunction({
  name: 'xai-study',
  entry: './handler.ts',
  // AppSync stops waiting at about 30 s. Scenario generation now fails closed.
  timeoutSeconds: 30,
  // Holds the RAG index in memory when AI mode is used.
  memoryMB: 1536,
  runtime: studyFunctionDefaults.runtime,
  architecture: studyFunctionDefaults.architecture,
  logging: studyFunctionDefaults.logging,
  environment: {
    CHAT_PROVIDER: 'bedrock',
    CHAT_MODEL: TUTOR_CHAT_MODEL,
    EMBEDDING_PROVIDER: 'bedrock',
    EMBEDDING_MODEL: 'amazon.titan-embed-text-v2:0',
    BEDROCK_REGION: 'us-east-1',
    ...powertoolsEnv('xai-study'),
  },
})
