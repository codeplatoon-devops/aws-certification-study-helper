import { PolicyStatement } from 'aws-cdk-lib/aws-iam'

/**
 * Converse is authorized by bedrock:InvokeModel. Converse and ConverseStream
 * are API names, not IAM actions. Nothing in this app streams.
 */
export const BEDROCK_INVOKE_ACTIONS = ['bedrock:InvokeModel'] as const

export function bedrockInvokeStatement(resources: string[]): PolicyStatement {
  return new PolicyStatement({
    actions: [...BEDROCK_INVOKE_ACTIONS],
    resources,
  })
}
