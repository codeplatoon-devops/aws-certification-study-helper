/**
 * CLF-C02 services the official exam guide lists as out of scope.
 * The list is non-exhaustive. This module flags only names that appear on it.
 * Read 2026-12-12 from the Cloud Practitioner out-of-scope page.
 * Amazon Personalize is in scope for AIF-C01, so AIF rows are not flagged here.
 */
export const CLF_OUT_OF_SCOPE_SOURCE =
  'https://docs.aws.amazon.com/aws-certification/latest/cloud-practitioner-02/clf-02-out-of-scope-services.html'

const CLF_OUT_OF_SCOPE: { phrase: string; service: string }[] = [
  { phrase: 'Amazon Personalize', service: 'Amazon Personalize' },
  { phrase: 'CodeDeploy', service: 'AWS CodeDeploy' },
  { phrase: 'GameLift', service: 'Amazon GameLift' },
]

export function clfOutOfScopeServices(text: string): string[] {
  const found: string[] = []
  for (const rule of CLF_OUT_OF_SCOPE) {
    if (text.includes(rule.phrase) && !found.includes(rule.service)) {
      found.push(rule.service)
    }
  }
  return found
}

export function currencyNote(services: string[]): string {
  return `Out of scope for CLF-C02: ${services.join(', ')}. Source: ${CLF_OUT_OF_SCOPE_SOURCE}`
}

export type LifecycleStatus = 'needs_edit' | 'retire'

export type LifecycleFlag = {
  status: LifecycleStatus
  service: string
  reason: string
  source: string
}

const FULL_SHUTDOWN =
  'https://docs.aws.amazon.com/general/latest/gr/full_shutdown_services.html'

const SHUTDOWN_PHRASES: { phrase: string; service: string }[] = [
  { phrase: 'Mobile Hub', service: 'AWS Mobile Hub' },
  { phrase: 'CodeStar', service: 'AWS CodeStar' },
  { phrase: 'Pinpoint', service: 'Amazon Pinpoint' },
  { phrase: 'Server Migration Service', service: 'AWS Server Migration Service' },
  { phrase: 'AWS IQ', service: 'AWS IQ' },
  { phrase: 'Lumberyard', service: 'Amazon Lumberyard' },
  { phrase: 'Amazon Chime', service: 'Amazon Chime' },
  { phrase: 'Mechanical Turk', service: 'Amazon Mechanical Turk' },
  { phrase: 'Snowmobile', service: 'AWS Snowmobile' },
]

const LIFECYCLE: Array<LifecycleFlag & { phrase: string; unless?: string }> = [
  ...SHUTDOWN_PHRASES.map((rule) => ({
    ...rule,
    status: 'retire' as const,
    reason: 'Full shutdown.',
    source: FULL_SHUTDOWN,
  })),
  {
    phrase: 'OpsWorks',
    service: 'AWS OpsWorks',
    status: 'retire',
    reason: 'Full shutdown.',
    source: FULL_SHUTDOWN,
  },
  {
    phrase: 'Elastic Transcoder',
    service: 'Amazon Elastic Transcoder',
    status: 'retire',
    reason: 'Full shutdown.',
    source: FULL_SHUTDOWN,
  },
  {
    phrase: 'Snowball Edge',
    service: 'AWS Snowball Edge',
    status: 'retire',
    reason: 'Full shutdown.',
    source: FULL_SHUTDOWN,
  },
  {
    phrase: 'Simple Monthly Calculator',
    service: 'AWS Simple Monthly Calculator',
    status: 'needs_edit',
    reason: 'Retired. Use the AWS Pricing Calculator.',
    source:
      'https://aws.amazon.com/blogs/aws-cloud-financial-management/la-time-to-say-goodbye-to-the-simple-monthly-calculator/',
  },
  {
    phrase: 'AWS Data Pipeline',
    service: 'AWS Data Pipeline',
    status: 'needs_edit',
    reason: 'Closed to new customers and in maintenance mode.',
    source:
      'https://docs.aws.amazon.com/datapipeline/latest/DeveloperGuide/what-is-datapipeline.html',
  },
  {
    phrase: 'Elasticsearch',
    service: 'Amazon Elasticsearch Service',
    status: 'needs_edit',
    reason: 'Renamed to Amazon OpenSearch Service.',
    source:
      'https://docs.aws.amazon.com/opensearch-service/latest/developerguide/rename.html',
  },
  {
    phrase: 'Elastic MapReduce',
    service: 'Amazon Elastic MapReduce',
    status: 'needs_edit',
    reason: 'Current exam-guide name is Amazon EMR.',
    source:
      'https://docs.aws.amazon.com/aws-certification/latest/cloud-practitioner-02/clf-02-in-scope-services.html',
  },
  {
    phrase: 'Scheduled RI',
    service: 'Scheduled Reserved Instances',
    status: 'needs_edit',
    reason: 'AWS no longer sells Scheduled Instances.',
    source:
      'https://docs.aws.amazon.com/AWSEC2/latest/APIReference/API_PurchaseScheduledInstances.html',
  },
  {
    phrase: 'CloudEndure',
    service: 'CloudEndure',
    status: 'needs_edit',
    reason: 'CloudEndure Disaster Recovery was discontinued. Use AWS Elastic Disaster Recovery.',
    source: 'https://docs.aws.amazon.com/drs/latest/userguide/FAQ.html',
  },
  {
    phrase: 'SageMaker',
    unless: 'SageMaker AI',
    service: 'Amazon SageMaker',
    status: 'needs_edit',
    reason: 'Renamed to Amazon SageMaker AI.',
    source: 'https://docs.aws.amazon.com/sagemaker/latest/dg/whatis.html',
  },
  {
    phrase: 'Personal Health Dashboard',
    service: 'AWS Personal Health Dashboard',
    status: 'needs_edit',
    reason: 'Renamed to AWS Health.',
    source: 'https://docs.aws.amazon.com/health/latest/ug/what-is-aws-health.html',
  },
  {
    phrase: 'CloudWatch Events',
    service: 'Amazon CloudWatch Events',
    status: 'needs_edit',
    reason: 'Renamed to Amazon EventBridge.',
    source: 'https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-what-is.html',
  },
  {
    phrase: 'Amazon Glacier',
    service: 'Amazon Glacier',
    status: 'needs_edit',
    reason: 'Renamed to the Amazon S3 Glacier storage classes.',
    source: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/storage-class-intro.html',
  },
  {
    phrase: 'Amazon Direct Connect',
    service: 'Amazon Direct Connect',
    status: 'needs_edit',
    reason: 'The service name is AWS Direct Connect.',
    source: 'https://docs.aws.amazon.com/directconnect/latest/UserGuide/Welcome.html',
  },
  {
    phrase: 'ClassicLink',
    service: 'EC2-ClassicLink',
    status: 'needs_edit',
    reason: 'EC2-Classic and ClassicLink were retired.',
    source: 'https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-classic-platform.html',
  },
]

export function productLifecycleFlags(text: string): LifecycleFlag[] {
  const found: LifecycleFlag[] = []
  for (const rule of LIFECYCLE) {
    if (!text.includes(rule.phrase)) continue
    if (rule.unless && text.includes(rule.unless)) continue
    if (found.some((item) => item.service === rule.service)) continue
    found.push({
      status: rule.status,
      service: rule.service,
      reason: rule.reason,
      source: rule.source,
    })
  }
  return found
}

export function strongestLifecycleStatus(
  flags: LifecycleFlag[],
): LifecycleStatus | null {
  if (flags.some((flag) => flag.status === 'retire')) return 'retire'
  if (flags.length > 0) return 'needs_edit'
  return null
}

export function lifecycleNote(flags: LifecycleFlag[]): string {
  return flags
    .map((flag) => `${flag.reason} ${flag.service} Source: ${flag.source}`)
    .join(' ')
    .slice(0, 500)
}
