import { defineBackend } from '@aws-amplify/backend'
import { Stack, Tags } from 'aws-cdk-lib'
import {
  CfnUserPoolDomain,
  ProviderAttribute,
  UserPoolIdentityProviderSaml,
  UserPoolIdentityProviderSamlMetadata,
} from 'aws-cdk-lib/aws-cognito'
import { PolicyStatement } from 'aws-cdk-lib/aws-iam'
import { auth } from './auth/resource'
import { data } from './data/resource'
import { FOXTROT_GROK_PROFILE_ARN } from './functions/xai-study/chatProfile'
import { xaiStudy } from './functions/xai-study/resource'
import { storage } from './storage/resource'

const backend = defineBackend({
  auth,
  data,
  storage,
  xaiStudy,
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
// that contain aws, amazon, or cognito. The prefix must stay foxtrot-cert-study:
// Identity Center already has that ACS URL.
const cognitoDomainPrefix = 'foxtrot-cert-study'
const cognitoIdpName = 'CodePlatoonIDC'
const localRedirect = 'http://localhost:5173/'
// Same URL as infra/terraform.tfvars saml_metadata_url.
const samlMetadataUrl =
  'https://portal.sso.us-east-1.amazonaws.com/saml/metadata/Mzg4NjkxMTk0NzI4X2lucy03MjIzYTkxOGRjOTMzYzlh'

const domain = backend.auth.resources.userPool.addDomain('UserPoolDomain', {
  cognitoDomain: { domainPrefix: cognitoDomainPrefix },
})
// Amplify writes oauth.domain only when this child id is UserPoolDomain
// (the auth construct name is empty, so the lookup is not amplifyAuthUserPoolDomain).
// Keep the deployed logical id so CloudFormation updates the existing domain.
const cfnDomain = domain.node.defaultChild as CfnUserPoolDomain
cfnDomain.overrideLogicalId('amplifyAuthUserPoolStudyHelperDomain91C62658')

const samlProvider = new UserPoolIdentityProviderSaml(
  backend.auth.resources.userPool,
  'CodePlatoonIdC',
  {
    userPool: backend.auth.resources.userPool,
    name: cognitoIdpName,
    metadata: UserPoolIdentityProviderSamlMetadata.url(samlMetadataUrl),
    attributeMapping: {
      email: ProviderAttribute.other('email'),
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
cfnUserPoolClient.callbackUrLs = [localRedirect]
cfnUserPoolClient.logoutUrLs = [localRedirect]
cfnUserPoolClient.allowedOAuthFlows = ['code']
cfnUserPoolClient.allowedOAuthScopes = ['openid', 'email', 'profile']
cfnUserPoolClient.allowedOAuthFlowsUserPoolClient = true
cfnUserPoolClient.node.addDependency(samlProvider)

// Blocks the public SignUp API. Federated first login can still create a user.
cfnUserPool.addPropertyOverride(
  'AdminCreateUserConfig.AllowAdminCreateUserOnly',
  true,
)

// Full-course RAG index (scripts/build-rag-index.mjs → rag-index/). Written
// only with the developer's AWS profile; no Cognito identity can read or
// write this prefix. The Lambda reads it for server-side retrieval.
const studyBucket = backend.storage.resources.bucket
studyBucket.grantRead(backend.xaiStudy.resources.lambda, 'rag-index/*')
backend.xaiStudy.addEnvironment('RAG_BUCKET', studyBucket.bucketName)
backend.xaiStudy.addEnvironment('RAG_INDEX_PREFIX', 'rag-index/')

// Bedrock invoke for the study Lambda. IAM rejects a policy ("legacy parsing")
// when one statement mixes a wildcard with a colon in a model id, or puts two
// wildcards in one ARN. Chat uses the tagged application profile. That profile
// routes to xai.grok-4.7 in us-east-1, us-east-2, and us-west-2.
const studyLambda = backend.xaiStudy.resources.lambda
const studyStack = Stack.of(studyLambda)
const bedrockActions = [
  'bedrock:InvokeModel',
  'bedrock:InvokeModelWithResponseStream',
  'bedrock:Converse',
  'bedrock:ConverseStream',
]
studyLambda.addToRolePolicy(
  new PolicyStatement({
    actions: bedrockActions,
    resources: [
      `arn:aws:bedrock:${studyStack.region}::foundation-model/amazon.titan-embed-text-v2:0`,
    ],
  }),
)
studyLambda.addToRolePolicy(
  new PolicyStatement({
    actions: bedrockActions,
    resources: [
      FOXTROT_GROK_PROFILE_ARN,
      'arn:aws:bedrock:us-east-1::foundation-model/xai.grok-4.7',
      'arn:aws:bedrock:us-east-2::foundation-model/xai.grok-4.7',
      'arn:aws:bedrock:us-west-2::foundation-model/xai.grok-4.7',
    ],
  }),
)
