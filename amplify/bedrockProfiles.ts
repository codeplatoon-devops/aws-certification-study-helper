import { CfnApplicationInferenceProfile } from 'aws-cdk-lib/aws-bedrock'
import type { Construct } from 'constructs'

export function foundationModelArn(region: string, modelId: string): string {
  return `arn:aws:bedrock:${region}::foundation-model/${modelId}`
}

export function addTaggedApplicationProfile(
  scope: Construct,
  id: string,
  props: {
    profileName: string
    foundationModelId: string
    region: string
  },
): CfnApplicationInferenceProfile {
  return new CfnApplicationInferenceProfile(scope, id, {
    inferenceProfileName: props.profileName,
    description: `Foxtrot study helper profile for ${props.foundationModelId}`,
    modelSource: {
      copyFrom: foundationModelArn(props.region, props.foundationModelId),
    },
    tags: [
      { key: 'Project', value: 'aws-cert-study' },
      { key: 'Cohort', value: 'foxtrot' },
    ],
  })
}
