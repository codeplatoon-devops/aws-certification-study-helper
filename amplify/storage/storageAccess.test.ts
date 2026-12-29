import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { App, Stack } from 'aws-cdk-lib'
import { Template } from 'aws-cdk-lib/assertions'
import { Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam'
import {
  staffClassLibraryWriteStatement,
  staffListBucketStatement,
  staffPrivateMaterialsStatement,
} from './staffAccess.ts'

const here = dirname(fileURLToPath(import.meta.url))

test('defineStorage grants Lambda read on rag-index and doc-snapshots', () => {
  const source = readFileSync(resolve(here, 'resource.ts'), 'utf8')
  assert.match(source, /allow\.resource\(xaiStudy\)\.to\(\['read'\]\)/)
  assert.match(source, /'rag-index\/\*'/)
  assert.match(source, /'doc-snapshots\/\*'/)
  assert.match(source, /'weekly-quiz-curriculum\/\*'/)
  assert.match(source, /allow\.resource\(weeklyQuiz\)\.to\(\['read'\]\)/)
  assert.match(source, /allow\.resource\(weeklyQuizGenerate\)\.to\(\['read'\]\)/)
  assert.equal(source.includes("allow.groups(['bank-reviewers']).to(['read', 'write'"), false)
})

test('backend.ts no longer grantReads the tutor Lambda or lists the bucket without a prefix', () => {
  const source = readFileSync(resolve(here, '../backend.ts'), 'utf8')
  assert.equal(source.includes('grantRead('), false)
  assert.equal(source.includes("actions: ['s3:ListBucket']"), false)
  assert.match(source, /staffListBucketStatement/)
})

test('staff ListBucket is limited to own private prefix and class-library', () => {
  const stack = new Stack(new App(), 'staff-storage')
  const role = new Role(stack, 'StaffRole', {
    assumedBy: new ServicePrincipal('lambda.amazonaws.com'),
  })
  const bucketArn = 'arn:aws:s3:::study-materials'
  role.addToPolicy(staffPrivateMaterialsStatement(bucketArn))
  role.addToPolicy(staffListBucketStatement(bucketArn, ['private', 'class-library']))
  const json = JSON.stringify(Template.fromStack(stack).toJSON())
  assert.match(json, /s3:prefix/)
  assert.match(json, /private\/materials\/\$\{cognito-identity.amazonaws.com:sub\}/)
  assert.equal(json.includes('"s3:ListBucket"') && !json.includes('s3:prefix'), false)
})

test('bank-reviewers class-library writes stay on the caller identity prefix', () => {
  const statement = staffClassLibraryWriteStatement(
    'arn:aws:s3:::study-materials',
  )
  const json = JSON.stringify(statement.toStatementJson())
  assert.match(json, /class-library\/\$\{cognito-identity.amazonaws.com:sub\}\/\*/)
  assert.equal(json.includes('class-library/*"'), false)
})
