import type { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime'
import { Tracer } from '@aws-lambda-powertools/tracer'

const clients = new Map<string, Promise<BedrockRuntimeClient>>()
const tracer = new Tracer({ serviceName: 'aws-cert-study' })

/**
 * One Bedrock client per region for the life of the execution environment.
 * Powertools Tracer wraps the SDK so each Bedrock call is an X-Ray subsegment.
 */
export function getBedrockClient(region: string): Promise<BedrockRuntimeClient> {
  let client = clients.get(region)
  if (!client) {
    client = createClient(region)
    clients.set(region, client)
    client.catch(() => clients.delete(region))
  }
  return client
}

async function createClient(region: string): Promise<BedrockRuntimeClient> {
  const { BedrockRuntimeClient } = await import('@aws-sdk/client-bedrock-runtime')
  const client = new BedrockRuntimeClient({ region })
  return tracer.captureAWSv3Client(client)
}
