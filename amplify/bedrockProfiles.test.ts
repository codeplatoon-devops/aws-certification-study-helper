import assert from 'node:assert/strict'
import { test } from 'node:test'
import { App, Stack } from 'aws-cdk-lib'
import { Template } from 'aws-cdk-lib/assertions'
import { addTaggedApplicationProfile } from './bedrockProfiles.ts'

test('tagged application inference profile copies the foundation model and carries cost tags', () => {
  const stack = new Stack(new App(), 'profiles')
  addTaggedApplicationProfile(stack, 'NovaProProfile', {
    profileName: 'aws-cert-study-foxtrot-nova-pro',
    foundationModelId: 'amazon.nova-pro-v1:0',
    region: 'us-east-1',
  })
  const template = Template.fromStack(stack)
  template.hasResourceProperties('AWS::Bedrock::ApplicationInferenceProfile', {
    InferenceProfileName: 'aws-cert-study-foxtrot-nova-pro',
    ModelSource: {
      CopyFrom: 'arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-pro-v1:0',
    },
  })
  const profile = Object.values(template.findResources('AWS::Bedrock::ApplicationInferenceProfile'))[0] as {
    Properties: { Tags: Array<{ Key: string; Value: string }> }
  }
  assert.deepEqual(
    [...profile.Properties.Tags].sort((a, b) => a.Key.localeCompare(b.Key)),
    [
      { Key: 'Cohort', Value: 'foxtrot' },
      { Key: 'Project', Value: 'aws-cert-study' },
    ],
  )
  const json = JSON.stringify(template.toJSON())
  assert.equal(json.includes('aws-cert-study-foxtrot-grok'), false)
})
