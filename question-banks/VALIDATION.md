# Question bank validation gate

**Policy:** Students never see upstream or contributor items until this gate passes.

## Audit checklist (per pack)

- [x] **Current use:** On 2026-12-12 instructors chose to ingest `ccp-questions` and `aip-questions` and validate each item in this app. Curriculum docs do not assign the CSVs by path. That does not block ingest. Unvalidated items stay `pending_review`.
- [ ] **Exam currency:** On 2026-12-12, CLF rows that name a service on the official [CLF-C02 out-of-scope list](https://docs.aws.amazon.com/aws-certification/latest/cloud-practitioner-02/clf-02-out-of-scope-services.html) were set to `needs_edit` (AWS CodeDeploy, Amazon Personalize, Amazon GameLift). Rows that name a product on the [full-shutdown list](https://docs.aws.amazon.com/general/latest/gr/full_shutdown_services.html) were set to `retire` (AWS OpsWorks, Amazon Elastic Transcoder, AWS Snowball Edge). The Simple Monthly Calculator is `needs_edit` because AWS retired it in favor of the Pricing Calculator. AWS Data Pipeline is `needs_edit` because it is closed to new customers. Amazon Personalize stays in scope for AIF-C01. The same full-shutdown list also retired AWS Mobile Hub, AWS CodeStar, Amazon Pinpoint, AWS Server Migration Service, AWS IQ, Amazon Lumberyard, Amazon Chime, Amazon Mechanical Turk, and AWS Snowmobile. Amazon Elasticsearch Service is `needs_edit` because AWS renamed it to Amazon OpenSearch Service. Amazon Elastic MapReduce is `needs_edit` because the exam guide name is Amazon EMR. Every pending CLF row that names the shared-responsibility model was read on 2026-12-12. 57 are `valid` because the keyed answer matches the [AWS Shared Responsibility Model](https://aws.amazon.com/compliance/shared-responsibility-model/). Four are `needs_edit`: one says AWS encrypts customer data in transit, one says hosted workloads are automatically compliant, one says customers inherit user and access management, and one says the customer patches the Amazon RDS guest operating system. Every pending CLF row that names a Well-Architected pillar was read on 2026-12-12. All 13 keyed answers match the [framework pillars](https://docs.aws.amazon.com/wellarchitected/latest/framework/the-pillars-of-the-framework.html), so they are `valid`. A billing spot-check on 2026-12-12 marked 80 CLF rows `valid` because the keyed answer matches current consolidated billing, Reserved Instance, Spot, or pay-as-you-go pricing. Two rows are `needs_edit` because a choice still offers Scheduled Reserved Instances, which AWS no longer sells. A support-plan spot-check on 2026-12-12 marked 55 CLF rows `valid` because the keyed answer matches current [AWS Support plans](https://docs.aws.amazon.com/awssupport/latest/user/aws-support-plans.html) or Trusted Advisor. Eight are `needs_edit`: permitted penetration tests no longer need advance approval, Basic Trusted Advisor is not seven core checks, infrastructure event management is a Unified Operations benefit, and a Technical Account Manager is not exclusive to Enterprise Support. A global-infrastructure spot-check on 2026-12-12 marked 83 CLF rows `valid` because the keyed answer matches the [AWS global infrastructure](https://docs.aws.amazon.com/whitepapers/latest/aws-overview/global-infrastructure.html). Three are `needs_edit`: CloudEndure Disaster Recovery was discontinued, one item still lists CloudEndure as a choice, and one keys a single Region when the question asks for the highest redundancy. An IAM spot-check on 2026-12-12 marked 48 CLF rows `valid` because the keyed answer matches current IAM users, groups, roles, policies, and least privilege. One row is `needs_edit` because the stem says IM1 instead of IAM. An S3 spot-check on 2026-12-12 marked 31 CLF rows `valid` because the keyed answer matches current Amazon S3 object storage, storage classes, and static website hosting. Rows that still say Amazon Glacier are `needs_edit` because that name is now the Amazon S3 Glacier storage classes. A VPC spot-check on 2026-12-12 marked 14 CLF rows `valid` because the keyed answer matches current Amazon VPC networking. Five are `needs_edit`: two say Amazon Direct Connect, one lists retired EC2 ClassicLink, one keys Amazon VPC for hybrid connectivity that AWS Direct Connect or Site-to-Site VPN provides, and one answer is missing a closing parenthesis. A CloudTrail and CloudWatch spot-check on 2026-12-12 marked 25 CLF rows `valid` because the keyed answer matches current API auditing or metrics and alarms. An EBS, EFS, and DynamoDB spot-check on 2026-12-12 marked 25 CLF rows `valid`. One row is `needs_edit` because a choice says ManaDB. A Lambda spot-check on 2026-12-12 marked 16 CLF rows `valid` because the keyed answer matches current event-driven serverless compute. An RDS and Aurora spot-check on 2026-12-12 marked 44 CLF rows `valid` because the keyed answer matches current managed relational databases, Multi-AZ failover, and read replicas. A Route 53, SQS, SNS, and KMS spot-check on 2026-12-12 marked 16 CLF rows `valid` because the keyed answer matches current DNS, queues, notifications, or encryption keys. A CloudFront spot-check on 2026-12-12 marked 14 CLF rows `valid` because the keyed answer matches the current global CDN. One row is `needs_edit` because the stem says tower latency. A load balancer, Shield, and WAF spot-check on 2026-12-12 marked 23 CLF rows `valid` because the keyed answer matches current traffic distribution, DDoS protection, or web application filtering. The live CLF table is 541 `valid`, 42 `retire`, 103 `needs_edit`, and 456 `pending_review`. The first 40 AIF rows were read on 2026-12-12. 36 are `valid` because the keyed answer matches [responsible AI practice](https://aws.amazon.com/ai/responsible-ai/). Rows that say Amazon SageMaker are `needs_edit` because that service was renamed to Amazon SageMaker AI. The same pass continued through the last AIF row. The live AIF table is 185 `valid`, 10 `needs_edit`, and 0 `pending_review`. Wrong-fact review of the remaining CLF rows is still open. Wrong-fact review of the remaining rows is still open.
- [ ] **Item statuses:** Each item tagged `valid` | `needs_edit` | `retire` in `validated/<cert>/manifest.json`.
- [x] **Multi-select:** Choose-N items are graded with set equality in `shared/grading.ts`. `shared/grading.test.ts` covers no partial credit. Practice treats `multi_select` answers as a set.
- [x] **Provenance:** Upstream `gitSha` `3040c5a9ea7dfd117d29f0edc34f5b691af0795c` is recorded on both manifests, with the source repo and path.
- [x] **Automated parse:** `npm run validate:banks` exits 0 for the published trees. `npm run validate:banks -- --upstream` parses all 1337 upstream rows, including the AIF question whose stem contains commas.

## Manifest shape (`validated/<cert>/manifest.json`)

```json
{
  "cert": "clf",
  "source": {
    "repo": "codeplatoon-devops/aico-instructor-resources",
    "path": "resources/ccp-questions",
    "gitSha": "PENDING_AUDIT",
    "fetchedAt": null
  },
  "validatedAt": null,
  "validator": null,
  "counts": { "valid": 0, "needs_edit": 0, "retire": 0, "pending_review": 0 },
  "items": []
}
```

Each `items[]` entry: `{ "id": "clf-1", "status": "valid", "file": "...", "question_number": 1, "notes": "" }`.

## Quarantine

- `question-banks/upstream/` may hold mirrors for audit; **not** loaded by Practice.
- `question-banks/incoming/` is contributor drop zone → `pending_review` only.
- `question-banks/validated/` is the only tree Practice bank mode reads.
