import assert from 'node:assert/strict'
import { test } from 'node:test'
import { App, Stack } from 'aws-cdk-lib'
import { Match, Template } from 'aws-cdk-lib/assertions'
import { Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  BEDROCK_INVOKE_ACTIONS,
  bedrockInvokeStatement,
} from './bedrockPolicy.ts'

const here = dirname(fileURLToPath(import.meta.url))

test('Bedrock invoke actions are only bedrock:InvokeModel', () => {
  assert.deepEqual([...BEDROCK_INVOKE_ACTIONS], ['bedrock:InvokeModel'])
})

test('synthesized Lambda policy grants InvokeModel and omits Converse', () => {
  const stack = new Stack(new App(), 'bedrock-iam')
  const role = new Role(stack, 'TutorRole', {
    assumedBy: new ServicePrincipal('lambda.amazonaws.com'),
  })
  role.addToPolicy(
    bedrockInvokeStatement([
      'arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-pro-v1:0',
    ]),
  )
  const template = Template.fromStack(stack)
  template.hasResourceProperties('AWS::IAM::Policy', {
    PolicyDocument: {
      Statement: Match.arrayWith([
        Match.objectLike({
          Action: 'bedrock:InvokeModel',
          Effect: 'Allow',
        }),
      ]),
    },
  })
  const json = JSON.stringify(template.toJSON())
  assert.equal(json.includes('bedrock:Converse'), false)
  assert.equal(json.includes('bedrock:InvokeModelWithResponseStream'), false)
})

test('backend.ts uses the InvokeModel-only action list', () => {
  const source = readFileSync(resolve(here, '../backend.ts'), 'utf8')
  assert.equal(source.includes('bedrock:Converse'), false)
  assert.equal(source.includes('bedrockInvokeStatement'), true)
  assert.equal(source.includes("bankReview.addEnvironment('CHAT_MODEL'"), false)
  assert.equal(source.includes('grokResources'), true)
  assert.match(source, /novaMicroProfile\.attrInferenceProfileArn/)
  assert.equal(source.includes('bankReviewLambda.addToRolePolicy(\n  bedrockInvokeStatement(grokResources)'), false)
})
