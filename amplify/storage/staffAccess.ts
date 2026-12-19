import { PolicyStatement } from 'aws-cdk-lib/aws-iam'

const identitySub = '${cognito-identity.amazonaws.com:sub}'

/**
 * Group roles replace the authenticated role. Amplify `allow.entity` attaches
 * only to the authenticated role, and `allow.groups` replaces `{entity_id}`
 * with `*`. Own-folder access for staff therefore stays in these statements.
 */
export function staffPrivateMaterialsStatement(bucketArn: string): PolicyStatement {
  return new PolicyStatement({
    actions: ['s3:GetObject', 's3:PutObject', 's3:DeleteObject'],
    resources: [`${bucketArn}/private/materials/${identitySub}/*`],
  })
}

export function staffClassLibraryReadStatement(bucketArn: string): PolicyStatement {
  return new PolicyStatement({
    actions: ['s3:GetObject'],
    resources: [`${bucketArn}/class-library/*`],
  })
}

export function staffClassLibraryWriteStatement(bucketArn: string): PolicyStatement {
  return new PolicyStatement({
    actions: ['s3:GetObject', 's3:PutObject', 's3:DeleteObject'],
    resources: [`${bucketArn}/class-library/${identitySub}/*`],
  })
}

export function staffListBucketStatement(
  bucketArn: string,
  scopes: Array<'private' | 'class-library' | 'own-class-library'>,
): PolicyStatement {
  const prefixes: string[] = []
  for (const scope of scopes) {
    if (scope === 'private') {
      prefixes.push(
        `private/materials/${identitySub}/`,
        `private/materials/${identitySub}/*`,
      )
    }
    if (scope === 'class-library') {
      prefixes.push('class-library/', 'class-library/*')
    }
    if (scope === 'own-class-library') {
      prefixes.push(
        `class-library/${identitySub}/`,
        `class-library/${identitySub}/*`,
      )
    }
  }
  return new PolicyStatement({
    actions: ['s3:ListBucket'],
    resources: [bucketArn],
    conditions: {
      StringLike: {
        's3:prefix': prefixes,
      },
    },
  })
}
