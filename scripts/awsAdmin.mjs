/**
 * Developer IAM helpers for local scripts. Uses AWS_PROFILE (codeplatoon),
 * not a Cognito password user.
 */
import { DynamoDBClient, ListTablesCommand } from '@aws-sdk/client-dynamodb'
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  PutCommand,
  ScanCommand,
} from '@aws-sdk/lib-dynamodb'
import { InvokeCommand, LambdaClient, ListFunctionsCommand } from '@aws-sdk/client-lambda'
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { randomUUID } from 'node:crypto'

const region = process.env.AWS_REGION || 'us-east-1'

export const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({ region }))
export const s3 = new S3Client({ region })
export const lambda = new LambdaClient({ region })

export async function resolveTable(modelName) {
  const names = []
  let start
  do {
    const page = await ddb.send(new ListTablesCommand({ ExclusiveStartTableName: start }))
    names.push(...(page.TableNames ?? []))
    start = page.LastEvaluatedTableName
  } while (start)
  const match = names.find((name) => name.startsWith(`${modelName}-`))
  if (!match) throw new Error(`No DynamoDB table starting with ${modelName}-`)
  return match
}

export async function scanAll(tableName) {
  const items = []
  let start
  do {
    const page = await ddb.send(
      new ScanCommand({ TableName: tableName, ExclusiveStartKey: start }),
    )
    items.push(...(page.Items ?? []))
    start = page.LastEvaluatedKey
  } while (start)
  return items
}

export async function putItem(tableName, item) {
  const now = new Date().toISOString()
  await ddb.send(
    new PutCommand({
      TableName: tableName,
      Item: {
        id: item.id ?? randomUUID(),
        createdAt: now,
        updatedAt: now,
        ...item,
      },
    }),
  )
}

export async function deleteItem(tableName, id) {
  await ddb.send(new DeleteCommand({ TableName: tableName, Key: { id } }))
}

export async function putObject(bucket, key, body, contentType) {
  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
    }),
  )
}

export async function resolveFunction(namePart) {
  let marker
  do {
    const page = await lambda.send(new ListFunctionsCommand({ Marker: marker }))
    const match = (page.Functions ?? []).find((fn) =>
      (fn.FunctionName ?? '').includes(namePart),
    )
    if (match?.FunctionName) return match.FunctionName
    marker = page.NextMarker
  } while (marker)
  throw new Error(`No Lambda function name containing ${namePart}`)
}

export async function invokeStudyField(functionName, fieldName, args) {
  const payload = {
    info: { fieldName },
    fieldName,
    arguments: args,
  }
  const result = await lambda.send(
    new InvokeCommand({
      FunctionName: functionName,
      Payload: Buffer.from(JSON.stringify(payload)),
    }),
  )
  const text = Buffer.from(result.Payload ?? []).toString('utf8')
  if (result.FunctionError) {
    throw new Error(`${fieldName} failed: ${text}`)
  }
  return JSON.parse(text)
}
