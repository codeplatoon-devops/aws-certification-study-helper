import { defineBackend } from '@aws-amplify/backend'
import { CfnDeletionPolicy, CfnResource, Duration, Stack, Tags } from 'aws-cdk-lib'
import {
  CfnUserPoolDomain,
  LambdaVersion,
  ProviderAttribute,
  UserPool,
  UserPoolIdentityProviderSaml,
  UserPoolIdentityProviderSamlMetadata,
  UserPoolOperation,
} from 'aws-cdk-lib/aws-cognito'
import { ManagedPolicy, Policy, PolicyStatement } from 'aws-cdk-lib/aws-iam'
import type { CfnFunction } from 'aws-cdk-lib/aws-lambda'
import { Bucket, CfnBucket } from 'aws-cdk-lib/aws-s3'
import { preTokenGeneration } from './auth/pre-token-generation/resource'
import { auth } from './auth/resource'
import { data } from './data/resource'
import { FOXTROT_GROK_PROFILE_ARN } from './functions/xai-study/chatProfile'
import {
  addTaggedApplicationProfile,
  foundationModelArn,
} from './bedrockProfiles'
import { bedrockInvokeStatement } from './iam/bedrockPolicy'
import { bankReview } from './functions/bank-review/resource'
import { cohortProgress } from './functions/cohort-progress/resource'
import { jeopardy } from './functions/jeopardy/resource'
import { weeklyQuiz } from './functions/weekly-quiz/resource'
import { weeklyQuizGenerate } from './functions/weekly-quiz-generate/resource'
import { TUTOR_CHAT_MODEL, xaiStudy } from './functions/xai-study/resource'
import { addStudyMonitoring, parseAlarmEmails } from './observability/monitoring'
import { loadStudyEnv } from './envConfig'
import { storage } from './storage/resource'
import {
  staffClassLibraryReadStatement,
  staffClassLibraryWriteStatement,
  staffListBucketStatement,
  staffPrivateMaterialsStatement,
} from './storage/staffAccess'

const backend = defineBackend({
  auth,
  data,
  storage,
  xaiStudy,
  bankReview,
  cohortProgress,
  jeopardy,
  weeklyQuiz,
  weeklyQuizGenerate,
  preTokenGeneration,
})

// Alarms, SNS email, and the operations dashboard. Created before the tag loop
// so the observability stack carries Project and Cohort.
addStudyMonitoring(backend.createStack('observability'), {
  alarmEmails: parseAlarmEmails(process.env.ALARM_EMAILS),
  tutor: backend.xaiStudy.resources.lambda,
  bankReview: backend.bankReview.resources.lambda,
  preToken: backend.preTokenGeneration.resources.lambda,
  cohortProgress: backend.cohortProgress.resources.lambda,
  jeopardy: backend.jeopardy.resources.lambda,
  weeklyQuiz: backend.weeklyQuiz.resources.lambda,
  weeklyQuizGenerate: backend.weeklyQuizGenerate.resources.lambda,
  weeklyQuizModel: 'amazon.nova-pro-v1:0',
  tutorChatModel: TUTOR_CHAT_MODEL,
})

// Cost allocation tags for the Phase 1 budget filter (user:Project$aws-cert-study).
// Applied to every stack in this backend, including nested auth, data, storage,
// and function stacks. Project and Cohort are already active cost allocation
// tags in the Code Platoon account. Spend appears only after a deploy creates
// resources that carry them.
const studyTags = {
  Project: 'aws-cert-study',
  Cohort: 'foxtrot',
} as const

for (const scope of backend.stack.node.findAll()) {
  if (!Stack.isStack(scope)) continue
  for (const [key, value] of Object.entries(studyTags)) {
    Tags.of(scope).add(key, value)
  }
}

// No guest/unauthenticated identity access for this study app.
const { cfnIdentityPool, cfnUserPool, cfnUserPoolClient } =
  backend.auth.resources.cfnResources
cfnIdentityPool.allowUnauthenticatedIdentities = false

// Hosted-UI domain for the Phase 2 SAML ACS URL. Cognito rejects prefixes
// that contain aws, amazon, or cognito. Foxtrot defaults keep the live ACS URL.
const studyEnv = loadStudyEnv()
const cognitoDomainPrefix = studyEnv.cognitoDomainPrefix
const cognitoIdpName = 'CodePlatoonIDC'
const redirectUrls = studyEnv.redirectUrls
const samlMetadataUrl = studyEnv.samlMetadataUrl

const domain = backend.auth.resources.userPool.addDomain('UserPoolDomain', {
  cognitoDomain: { domainPrefix: cognitoDomainPrefix },
})
// Amplify writes oauth.domain only when this child id is UserPoolDomain
// (the auth construct name is empty, so the lookup is not amplifyAuthUserPoolDomain).
// Keep the deployed logical id so CloudFormation updates the existing domain.
const cfnDomain = domain.node.defaultChild as CfnUserPoolDomain
if (studyEnv.keepFoxtrotDomainLogicalId) {
  cfnDomain.overrideLogicalId('amplifyAuthUserPoolStudyHelperDomain91C62658')
}

const samlProvider = new UserPoolIdentityProviderSaml(
  backend.auth.resources.userPool,
  'CodePlatoonIdC',
  {
    userPool: backend.auth.resources.userPool,
    name: cognitoIdpName,
    metadata: UserPoolIdentityProviderSamlMetadata.url(samlMetadataUrl),
    attributeMapping: {
      email: ProviderAttribute.other('email'),
      givenName: ProviderAttribute.other('given_name'),
    },
    idpSignout: true,
    // Cognito's documented path is SP-initiated: the app calls /oauth2/authorize,
    // and Cognito sets RelayState. The portal tile opens the app, which starts
    // that call. IdP-initiated stays on so a portal SAML POST is not rejected.
    // A client with this on cannot also list the Cognito user pool as a provider.
    idpInitiated: true,
  },
)

cfnUserPoolClient.supportedIdentityProviders = [cognitoIdpName]
cfnUserPoolClient.callbackUrLs = redirectUrls
cfnUserPoolClient.logoutUrLs = redirectUrls
cfnUserPoolClient.allowedOAuthFlows = ['code']
cfnUserPoolClient.allowedOAuthScopes = ['openid', 'email', 'profile']
cfnUserPoolClient.allowedOAuthFlowsUserPoolClient = true
cfnUserPoolClient.explicitAuthFlows = ['ALLOW_REFRESH_TOKEN_AUTH']
cfnUserPoolClient.node.addDependency(samlProvider)

// Blocks the public SignUp API. Federated first login can still create a user.
cfnUserPool.addPropertyOverride(
  'AdminCreateUserConfig.AllowAdminCreateUserOnly',
  true,
)

// Version 2 so the access token, not only the ID token, carries
// bank-reviewers. The Identity Center user type Instructor or TA is
// what opens that group. Students stay on the authenticated role.
const userPool = backend.auth.resources.userPool as UserPool
userPool.addTrigger(
  UserPoolOperation.PRE_TOKEN_GENERATION_CONFIG,
  backend.preTokenGeneration.resources.lambda,
  LambdaVersion.V2_0,
)
const preTokenLambda = backend.preTokenGeneration.resources.lambda
backend.preTokenGeneration.addEnvironment(
  'IDENTITY_STORE_ID',
  studyEnv.identityStoreId,
)
preTokenLambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['identitystore:GetUserId', 'identitystore:DescribeUser'],
    resources: [
      `arn:aws:identitystore::${studyEnv.accountId}:identitystore/${studyEnv.identityStoreId}`,
      `arn:aws:identitystore::${studyEnv.accountId}:identitystore/${studyEnv.identityStoreId}/*`,
      // DescribeUser authorizes against the user ARN, not only the store.
      'arn:aws:identitystore:::user/*',
    ],
  }),
)
// AdminAddUserToGroup comes from defineAuth access:
// allow.resource(preTokenGeneration).to(['addUserToGroup']).
// defineAuth triggers have no event-version option, so V2_0 stays on addTrigger.

// Full-course RAG index (scripts/build-rag-index.mjs → rag-index/). Written
// only with the developer's AWS profile; no Cognito identity can read or
// write this prefix. The Lambda reads it for server-side retrieval.
const bankTable = backend.data.resources.tables['BankItem']
backend.bankReview.addEnvironment('BANK_ITEM_TABLE_NAME', bankTable.tableName)
backend.bankReview.addEnvironment(
  'BANK_ITEM_INDEX_NAME',
  'bankItemsByCertAndStatus',
)
bankTable.grantReadWriteData(backend.bankReview.resources.lambda)

const jeopardySessionTable = backend.data.resources.tables['JeopardySession']
const jeopardyJoinCodeTable = backend.data.resources.tables['JeopardyJoinCode']
const jeopardyParticipantTable = backend.data.resources.tables['JeopardyParticipant']
const jeopardyRoundTable = backend.data.resources.tables['JeopardyRound']
const jeopardySubmissionTable = backend.data.resources.tables['JeopardySubmission']
const jeopardyTournamentTable = backend.data.resources.tables['JeopardyTournament']
const jeopardyTournamentEntryTable =
  backend.data.resources.tables['JeopardyTournamentEntry']
const jeopardyLambda = backend.jeopardy.resources.lambda
backend.jeopardy.addEnvironment(
  'JEOPARDY_SESSION_TABLE_NAME',
  jeopardySessionTable.tableName,
)
backend.jeopardy.addEnvironment(
  'JEOPARDY_JOIN_CODE_TABLE_NAME',
  jeopardyJoinCodeTable.tableName,
)
backend.jeopardy.addEnvironment(
  'JEOPARDY_PARTICIPANT_TABLE_NAME',
  jeopardyParticipantTable.tableName,
)
backend.jeopardy.addEnvironment(
  'JEOPARDY_ROUND_TABLE_NAME',
  jeopardyRoundTable.tableName,
)
backend.jeopardy.addEnvironment(
  'JEOPARDY_SUBMISSION_TABLE_NAME',
  jeopardySubmissionTable.tableName,
)
backend.jeopardy.addEnvironment(
  'JEOPARDY_SUBMISSION_INDEX_NAME',
  'jeopardySubmissionsBySessionIdAndStudentRound',
)
backend.jeopardy.addEnvironment('BANK_ITEM_TABLE_NAME', bankTable.tableName)
backend.jeopardy.addEnvironment(
  'BANK_ITEM_INDEX_NAME',
  'bankItemsByCertAndStatus',
)
backend.jeopardy.addEnvironment(
  'JEOPARDY_TOURNAMENT_TABLE_NAME',
  jeopardyTournamentTable.tableName,
)
backend.jeopardy.addEnvironment(
  'JEOPARDY_TOURNAMENT_ENTRY_TABLE_NAME',
  jeopardyTournamentEntryTable.tableName,
)
backend.jeopardy.addEnvironment(
  'JEOPARDY_SESSION_TOURNAMENT_INDEX_NAME',
  'jeopardySessionsByTournamentId',
)
jeopardySessionTable.grantReadWriteData(jeopardyLambda)
jeopardyTournamentTable.grantReadWriteData(jeopardyLambda)
jeopardyTournamentEntryTable.grantReadWriteData(jeopardyLambda)
jeopardyJoinCodeTable.grantReadWriteData(jeopardyLambda)
jeopardyParticipantTable.grantReadWriteData(jeopardyLambda)
jeopardyRoundTable.grantReadWriteData(jeopardyLambda)
jeopardySubmissionTable.grantReadWriteData(jeopardyLambda)
bankTable.grantReadWriteData(jeopardyLambda)
jeopardyLambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:Query'],
    resources: [`${bankTable.tableArn}/index/*`],
  }),
)
jeopardyLambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:Query'],
    resources: [`${jeopardySubmissionTable.tableArn}/index/*`],
  }),
)
jeopardyLambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:Query'],
    resources: [`${jeopardySessionTable.tableArn}/index/*`],
  }),
)

const attemptTable = backend.data.resources.tables['Attempt']
const profileTable = backend.data.resources.tables['StudentProfile']
backend.jeopardy.addEnvironment(
  'STUDENT_PROFILE_TABLE_NAME',
  profileTable.tableName,
)
profileTable.grantReadData(jeopardyLambda)
backend.jeopardy.addEnvironment('IDENTITY_STORE_ID', studyEnv.identityStoreId)
jeopardyLambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['identitystore:GetUserId', 'identitystore:DescribeUser'],
    resources: [
      `arn:aws:identitystore::${studyEnv.accountId}:identitystore/${studyEnv.identityStoreId}`,
      `arn:aws:identitystore::${studyEnv.accountId}:identitystore/${studyEnv.identityStoreId}/*`,
      'arn:aws:identitystore:::user/*',
    ],
  }),
)
backend.cohortProgress.addEnvironment('ATTEMPT_TABLE_NAME', attemptTable.tableName)
backend.cohortProgress.addEnvironment(
  'STUDENT_PROFILE_TABLE_NAME',
  profileTable.tableName,
)
attemptTable.grantReadData(backend.cohortProgress.resources.lambda)
profileTable.grantReadData(backend.cohortProgress.resources.lambda)
backend.cohortProgress.addEnvironment('BANK_ITEM_TABLE_NAME', bankTable.tableName)
bankTable.grantReadData(backend.cohortProgress.resources.lambda)
// Physical names, not cross-stack refs. The data stack already feeds the
// function and auth stacks; reading those Lambda names back creates a cycle.
backend.cohortProgress.addEnvironment(
  'TUTOR_FUNCTION_NAME',
  'amplify-awscertificationstu-xaistudylambda66591D38-o4UqUxcRD4ke',
)
backend.cohortProgress.addEnvironment(
  'BANK_FUNCTION_NAME',
  'amplify-awscertifications-bankreviewlambda4A93C09C-PwV4itJ7ag3p',
)
backend.cohortProgress.addEnvironment(
  'PRETOKEN_FUNCTION_NAME',
  'amplify-awscertifications-pretokengenerationlambda-zhri7Lppvd5t',
)
backend.cohortProgress.addEnvironment('TUTOR_CHAT_MODEL', TUTOR_CHAT_MODEL)
backend.cohortProgress.addEnvironment(
  'IDENTITY_STORE_ID',
  studyEnv.identityStoreId,
)
backend.cohortProgress.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    // DescribeAlarms with a name prefix is authorized as alarm:*.
    // GetMetricData does not support resource-level ARNs.
    actions: ['cloudwatch:DescribeAlarms', 'cloudwatch:GetMetricData'],
    resources: ['*'],
  }),
)
backend.cohortProgress.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['identitystore:ListUsers'],
    resources: [
      `arn:aws:identitystore::${studyEnv.accountId}:identitystore/${studyEnv.identityStoreId}`,
      'arn:aws:identitystore:::user/*',
    ],
  }),
)
backend.cohortProgress.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    // ListUsers also authorizes the matching Identity Center directory reads.
    actions: ['sso-directory:ListUsers', 'sso-directory:SearchUsers'],
    resources: ['*'],
  }),
)
const weeklyQuizLambda = backend.weeklyQuiz.resources.lambda
const weeklyQuizGenerateLambda = backend.weeklyQuizGenerate.resources.lambda
const weeklyQuizTables = [
  'CohortMember',
  'CurriculumWeek',
  'WeeklyQuizJob',
  'WeeklyQuizQuestion',
  'WeeklyQuizRelease',
  'WeeklyQuizAttempt',
] as const
const weeklyQuizGenerateTables = [
  'CurriculumWeek',
  'WeeklyQuizJob',
  'WeeklyQuizQuestion',
] as const
const weeklyQuizEnvNames = {
  CohortMember: 'COHORT_MEMBER_TABLE_NAME',
  CurriculumWeek: 'CURRICULUM_WEEK_TABLE_NAME',
  WeeklyQuizJob: 'WEEKLY_QUIZ_JOB_TABLE_NAME',
  WeeklyQuizQuestion: 'WEEKLY_QUIZ_QUESTION_TABLE_NAME',
  WeeklyQuizRelease: 'WEEKLY_QUIZ_RELEASE_TABLE_NAME',
  WeeklyQuizAttempt: 'WEEKLY_QUIZ_ATTEMPT_TABLE_NAME',
} as const
for (const model of weeklyQuizTables) {
  const quizTable = backend.data.resources.tables[model]
  backend.weeklyQuiz.addEnvironment(weeklyQuizEnvNames[model], quizTable.tableName)
  quizTable.grantReadWriteData(weeklyQuizLambda)
}
for (const model of weeklyQuizGenerateTables) {
  const quizTable = backend.data.resources.tables[model]
  backend.weeklyQuizGenerate.addEnvironment(weeklyQuizEnvNames[model], quizTable.tableName)
  if (model === 'CurriculumWeek') quizTable.grantReadData(weeklyQuizGenerateLambda)
  else quizTable.grantReadWriteData(weeklyQuizGenerateLambda)
}
backend.weeklyQuiz.addEnvironment('IDENTITY_STORE_ID', studyEnv.identityStoreId)
weeklyQuizLambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['identitystore:GetUserId', 'identitystore:DescribeUser'],
    resources: [
      `arn:aws:identitystore::${studyEnv.accountId}:identitystore/${studyEnv.identityStoreId}`,
      `arn:aws:identitystore::${studyEnv.accountId}:identitystore/${studyEnv.identityStoreId}/*`,
      'arn:aws:identitystore:::user/*',
    ],
  }),
)
backend.weeklyQuiz.addEnvironment(
  'CURRICULUM_BUCKET',
  'amplify-awscertifications-studymaterialsbuckete077-5cfmkdpn79pe',
)
backend.weeklyQuizGenerate.addEnvironment(
  'CURRICULUM_BUCKET',
  'amplify-awscertifications-studymaterialsbuckete077-5cfmkdpn79pe',
)
backend.weeklyQuiz.addEnvironment(
  'GENERATE_FUNCTION_NAME',
  weeklyQuizGenerateLambda.functionName,
)
weeklyQuizLambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['lambda:InvokeFunction'],
    resources: [weeklyQuizGenerateLambda.functionArn],
  }),
)

attemptTable.grantWriteData(backend.bankReview.resources.lambda)
backend.bankReview.addEnvironment('ATTEMPT_TABLE_NAME', attemptTable.tableName)
backend.bankReview.resources.lambda.addToRolePolicy(
  new PolicyStatement({
    actions: ['dynamodb:Query'],
    resources: [`${bankTable.tableArn}/index/*`],
  }),
)

const studyBucket = backend.storage.resources.bucket as Bucket
// Official-doc page text for a cohort. Re-uploading resets the 21-day clock.
// Student uploads and the class library are not under this prefix.
studyBucket.addLifecycleRule({
  id: 'expire-doc-snapshots-21-days',
  prefix: 'doc-snapshots/',
  expiration: Duration.days(21),
})
studyBucket.addLifecycleRule({
  id: 'expire-noncurrent-versions-30-days',
  noncurrentVersionExpiration: Duration.days(30),
})
studyBucket.addLifecycleRule({
  id: 'clean-expired-delete-markers',
  expiredObjectDeleteMarker: true,
})
// Physical bucket name. A storage-stack import here, plus storage reading the
// tutor role, is a CloudFormation cycle between the function and storage stacks.
backend.xaiStudy.addEnvironment(
  'RAG_BUCKET',
  'amplify-awscertifications-studymaterialsbuckete077-5cfmkdpn79pe',
)
backend.xaiStudy.addEnvironment('RAG_INDEX_PREFIX', 'rag-index/')
backend.xaiStudy.addEnvironment('DOC_SNAPSHOT_PREFIX', 'doc-snapshots/')

// Bedrock invoke for the study Lambda and optional bank currency checks.
// IAM rejects a policy ("legacy parsing") when one statement mixes a wildcard
// with a colon in a model id, or puts two wildcards in one ARN. Chat uses the
// tagged application profile. That profile routes to xai.grok-4.7 in us-east-1,
// us-east-2, and us-west-2.
const studyLambda = backend.xaiStudy.resources.lambda
const bankReviewLambda = backend.bankReview.resources.lambda
const studyStack = Stack.of(studyLambda)
const novaProProfile = addTaggedApplicationProfile(studyStack, 'NovaProProfile', {
  profileName: 'aws-cert-study-foxtrot-nova-pro',
  foundationModelId: TUTOR_CHAT_MODEL,
  region: studyStack.region,
})
const titanEmbedProfile = addTaggedApplicationProfile(
  studyStack,
  'TitanEmbedProfile',
  {
    profileName: 'aws-cert-study-foxtrot-titan-embed-v2',
    foundationModelId: 'amazon.titan-embed-text-v2:0',
    region: studyStack.region,
  },
)
const novaMicroProfile = addTaggedApplicationProfile(
  Stack.of(bankReviewLambda),
  'NovaMicroProfile',
  {
    profileName: 'aws-cert-study-foxtrot-nova-micro',
    foundationModelId: 'amazon.nova-micro-v1:0',
    region: studyStack.region,
  },
)
// Live Grok profile stays imported by ARN. Do not recreate or delete it here.
const grokResources = [
  FOXTROT_GROK_PROFILE_ARN,
  'arn:aws:bedrock:us-east-1::foundation-model/xai.grok-4.7',
  'arn:aws:bedrock:us-east-2::foundation-model/xai.grok-4.7',
  'arn:aws:bedrock:us-west-2::foundation-model/xai.grok-4.7',
]
studyLambda.addToRolePolicy(
  bedrockInvokeStatement([
    titanEmbedProfile.attrInferenceProfileArn,
    foundationModelArn(studyStack.region, 'amazon.titan-embed-text-v2:0'),
  ]),
)
studyLambda.addToRolePolicy(bedrockInvokeStatement(grokResources))
// X-Ray on the tutor only, so slow Bedrock replies show up per call.
// X-Ray write actions do not support resource-level permissions.
;(studyLambda.node.defaultChild as CfnFunction).tracingConfig = { mode: 'Active' }
studyLambda.role?.addManagedPolicy(
  ManagedPolicy.fromAwsManagedPolicyName('AWSXRayDaemonWriteAccess'),
)
// Tutor chat uses the tagged Nova Pro profile so spend carries Project tags.
studyLambda.addToRolePolicy(
  bedrockInvokeStatement([
    novaProProfile.attrInferenceProfileArn,
    foundationModelArn(studyStack.region, TUTOR_CHAT_MODEL),
  ]),
)
backend.xaiStudy.addEnvironment('CHAT_MODEL', novaProProfile.attrInferenceProfileArn)
// Keep EMBEDDING_MODEL as the Titan foundation id so the RAG index model check
// still matches. Invoke through the tagged profile.
backend.xaiStudy.addEnvironment(
  'EMBEDDING_INVOKE_MODEL',
  titanEmbedProfile.attrInferenceProfileArn,
)
// Lowest-cost currency checks: Nova Micro (not Grok). Separate from tutor chat.
bankReviewLambda.addToRolePolicy(
  bedrockInvokeStatement([
    novaMicroProfile.attrInferenceProfileArn,
    foundationModelArn(studyStack.region, 'amazon.nova-micro-v1:0'),
  ]),
)
backend.bankReview.addEnvironment(
  'CURRENCY_MODEL',
  novaMicroProfile.attrInferenceProfileArn,
)
backend.bankReview.addEnvironment('BEDROCK_REGION', 'us-east-1')

const weeklyQuizNovaProfile = addTaggedApplicationProfile(
  Stack.of(weeklyQuizGenerateLambda),
  'WeeklyQuizNovaProfile',
  {
    profileName: 'aws-cert-study-foxtrot-weekly-quiz-nova-pro',
    foundationModelId: 'amazon.nova-pro-v1:0',
    region: studyStack.region,
  },
)
weeklyQuizGenerateLambda.addToRolePolicy(
  bedrockInvokeStatement([
    weeklyQuizNovaProfile.attrInferenceProfileArn,
    foundationModelArn(studyStack.region, 'amazon.nova-pro-v1:0'),
  ]),
)
backend.weeklyQuizGenerate.addEnvironment(
  'WEEKLY_QUIZ_MODEL',
  weeklyQuizNovaProfile.attrInferenceProfileArn,
)
backend.weeklyQuizGenerate.addEnvironment('BEDROCK_REGION', 'us-east-1')
;(weeklyQuizGenerateLambda.node.defaultChild as CfnFunction).tracingConfig = {
  mode: 'Active',
}
weeklyQuizGenerateLambda.role?.addManagedPolicy(
  ManagedPolicy.fromAwsManagedPolicyName('AWSXRayDaemonWriteAccess'),
)

// Group roles replace the authenticated role. bank-reviewers (Instructors
// and TAs) get private uploads plus class-library publish. cohort-reports
// keeps private uploads and class-library read only — students never write
// class-library. Do not grant another identity's files.
const materialsBucketArn = backend.storage.resources.bucket.bucketArn

{
  const role = backend.auth.resources.groups['bank-reviewers'].role
  const policy = new Policy(studyBucket, 'bank-reviewersOwnMaterials', {
    statements: [
      staffPrivateMaterialsStatement(materialsBucketArn),
      staffClassLibraryReadStatement(materialsBucketArn),
      staffClassLibraryWriteStatement(materialsBucketArn),
      staffListBucketStatement(materialsBucketArn, [
        'private',
        'class-library',
        'own-class-library',
      ]),
    ],
  })
  policy.attachToRole(role)
}

{
  const role = backend.auth.resources.groups['cohort-reports'].role
  const policy = new Policy(studyBucket, 'cohort-reportsOwnMaterials', {
    statements: [
      staffPrivateMaterialsStatement(materialsBucketArn),
      staffClassLibraryReadStatement(materialsBucketArn),
      staffListBucketStatement(materialsBucketArn, ['private', 'class-library']),
    ],
  })
  policy.attachToRole(role)
}

// Review decisions and student progress live only in DynamoDB today.
// Retain tables and the user pool across stack deletes; enable PITR so
// a bad replace can still be restored. This is the Foxtrot Amplify backend
// used as the cohort API — treat it as durable until a separate prod stack exists.
cfnUserPool.deletionProtection = 'ACTIVE'
for (const construct of backend.data.stack.node.findAll()) {
  if (!(construct instanceof CfnResource)) continue
  if (construct.cfnResourceType !== 'Custom::AmplifyDynamoDBTable') continue
  construct.addPropertyOverride('pointInTimeRecoverySpecification', {
    pointInTimeRecoveryEnabled: true,
  })
  construct.addPropertyOverride('deletionProtectionEnabled', true)
  construct.cfnOptions.deletionPolicy = CfnDeletionPolicy.RETAIN
  construct.cfnOptions.updateReplacePolicy = CfnDeletionPolicy.RETAIN
  const tablePath = construct.node.path
  if (tablePath.includes('/CohortMember/') || tablePath.includes('/WeeklyQuizAttempt/')) {
    construct.addPropertyOverride('timeToLiveSpecification', {
      attributeName: 'ttl',
      enabled: true,
    })
  }
}

const cfnMaterialsBucket = studyBucket.node.defaultChild as CfnBucket
cfnMaterialsBucket.versioningConfiguration = { status: 'Enabled' }
cfnMaterialsBucket.cfnOptions.deletionPolicy = CfnDeletionPolicy.RETAIN
cfnMaterialsBucket.cfnOptions.updateReplacePolicy = CfnDeletionPolicy.RETAIN
