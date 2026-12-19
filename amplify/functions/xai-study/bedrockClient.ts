import type { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime'
import AWSXRay from 'aws-xray-sdk-core'

const clients = new Map<string, Promise<BedrockRuntimeClient>>()

/**
 * One Bedrock client per region for the life of the execution environment.
 * Lambda sets AWS_XRAY_DAEMON_ADDRESS only when active tracing is on; the
 * client is then wrapped so each Bedrock call is its own X-Ray subsegment.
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
  return process.env.AWS_XRAY_DAEMON_ADDRESS ? AWSXRay.captureAWSv3Client(client) : client
}
