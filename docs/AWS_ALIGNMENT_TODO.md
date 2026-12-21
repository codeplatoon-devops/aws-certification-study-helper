# AWS alignment to-do list

Reviewed 2026-12-19 by the curriculum instructor. The question: does this app use each AWS service the way the documentation and our course teach it? Students will read this code and the account. Anything we would mark down in a student project has to be fixed here first.

This list is a dated review. Later commits changed some of the cited code, including Bedrock IAM actions, AppSync error logging, storage prefix checks, the tutor timeout, and the `api.x.ai` path. Re-read the current file and the live account before treating an item as still open. Pickup context: [`HANDOFF.md`](../HANDOFF.md).

The review covered `amplify/`, `infra/`, `scripts/`, the uncommitted observability work, and read-only checks of account `388691194728` (profile `codeplatoon`, `us-east-1`). Every finding below comes from the code, a live read, or both. No AWS resource was changed during the review.

## How to work these items

1. **Load the skill first.** `AGENTS.md` maps each service to a skill under `~/.agents/skills/`. Each item names the skill and the reference file. Read it before you write code.
2. **One branch per item.** Run `npm run ci` before you ask for review.
3. **Do not deploy.** The cohort's live backend is the Amplify sandbox `--identifier foxtrot` (item 4 explains why that is a problem). Running `npm run sandbox` or `sandbox:once` from your branch replaces production with your branch. A senior deploys merged work.
4. **Prove it in tests where you can.** `amplify/observability/monitoring.test.ts` shows how to assert on synthesized CloudFormation with `aws-cdk-lib/assertions`. Use that pattern for IAM, Lambda, and S3 changes.
5. **After a senior deploys,** read the resource back as `AGENTS.md` requires: stack status, physical ID, ARN, and tags `Project=aws-cert-study` and `Cohort=foxtrot`. Paste the read-back into the PR.

**Who** on each item:

- **Junior**: you can do it end to end.
- **Junior + review**: you write it, and a senior reviews before merge.
- **Sign-off**: you prepare the change and the commands. The instructor runs them. These delete cloud resources, change IAM in the account, touch secrets, or move live data. `AGENTS.md` says we stop and ask for those.

## Summary

| # | Priority | Item | Who |
|---|---|---|---|
| 1 | P0 | Lambda IAM policies name Bedrock actions that do not exist | Junior |
| 2 | P0 | A hand-made IAM policy on both staff roles is not in code | Sign-off |
| 3 | P0 | Storage access is hand-written IAM and can list every student's files | Junior + review |
| 4 | P1 | Production runs on an Amplify sandbox | Sign-off (epic) |
| 5 | P1 | Hard-coded IDs block every second environment | Junior + review |
| 6 | P1 | Most Bedrock spend has no cost tags | Junior + review |
| 7 | P1 | Tutor Lambda timeout is 6× what AppSync will wait | Junior |
| 8 | P1 | AppSync API has no logging | Junior |
| 9 | P1 | Static site is built by a CLI script, not infrastructure as code | Junior + review |
| 10 | P1 | Terraform state lives on one laptop | Sign-off |
| 11 | P2 | Lambda logs, metrics, and tracing are hand-rolled | Junior + review |
| 12 | P2 | Versioned bucket keeps old versions forever | Junior |
| 13 | P2 | Cognito app client allows password flows nobody should use | Junior + review |
| 14 | P2 | Remove the `api.x.ai` escape hatch | Junior |
| 15 | P3 | SDK clients, `$amplify/env`, Graviton | Junior |
| 16 | P3 | Cohort report scans whole tables | Junior + review |

The decision items at the end (AI Kit, Guardrails, Knowledge Bases, CloudTrail) are for the instructor and are not junior work.

---

## P0: fix before students look

### 1. Lambda IAM policies name Bedrock actions that do not exist

**Skill:** `aws-iam` (`references/common-pitfalls.md`), `amazon-bedrock`

**Problem.** [amplify/backend.ts:208-213](../amplify/backend.ts#L208-L213) grants `bedrock:Converse` and `bedrock:ConverseStream`. Those are not IAM actions. The Bedrock API reference says Converse needs `bedrock:InvokeModel`, and ConverseStream needs `bedrock:InvokeModelWithResponseStream`. IAM Access Analyzer reports this as an error on the live roles:

```
ERROR  INVALID_ACTION  The action bedrock:Converse does not exist.        (xai-study role ×3, bank-review role ×2)
ERROR  INVALID_ACTION  The action bedrock:ConverseStream does not exist.
```

Nothing in the app streams, so `InvokeModelWithResponseStream` is not needed either.

`bank-review` is also allowed to call Grok ([amplify/backend.ts:252-257](../amplify/backend.ts#L252-L257)) even though it only uses Nova Micro. The Grok grant is there only because [currencyValidate.ts:85-90](../amplify/functions/bank-review/currencyValidate.ts#L85-L90) falls back to the Grok profile.

**Do.**
- Set `bedrockActions` to `['bedrock:InvokeModel']`.
- Delete the `bankReviewLambda` Grok statement, and remove the `FOXTROT_GROK_PROFILE_ARN` fallback from `resolveCurrencyModel()`. When no model is set, fail with a clear error.
- Remove the duplicate `CHAT_MODEL` env var on bank-review ([amplify/backend.ts:269](../amplify/backend.ts#L269)).

**Done when.** After deploy, `aws accessanalyzer validate-policy --policy-type IDENTITY_POLICY` returns no findings for both role policies. The tutor and a bank draw still work.

### 2. A hand-made IAM policy on both staff roles is not in code

**Skill:** `aws-iam` · **Who:** Sign-off. This deletes IAM policies in the account.

**Problem.** The `bank-reviewers` and `cohort-reports` group roles each have an inline policy named `group-own-materials-access`. CloudFormation did not create it. It was added by hand on 2026-12-12, when a sandbox deploy ran out of memory (see `git show ddd52a6`). The CloudFormation-managed policies (`...bankreviewersOwnMaterials...`, `...cohortreportsOwnMaterials...`) are now deployed, so the hand-made copy is redundant.

It is also broader than the code. On the `cohort-reports` role it allows `PutObject` and `DeleteObject` on `class-library/${sub}/*`. The code says cohort-reports must not write to the class library ([amplify/backend.ts:272-275](../amplify/backend.ts#L272-L275)). A drift check shows nothing, because CloudFormation never knew about this policy. A student who opens the role in the console will see it.

**Do (junior).** Write a short note that compares the two policies statement by statement and confirms the managed policy covers everything staff need. Include the exact commands:

```bash
aws iam delete-role-policy --role-name <bank-reviewers role> --policy-name group-own-materials-access --profile codeplatoon
aws iam delete-role-policy --role-name <cohort-reports role> --policy-name group-own-materials-access --profile codeplatoon
```

Save `get-role-policy` output first so the deletion can be reversed.

**Do (instructor).** Run them.

**Done when.** `aws iam list-role-policies` on each role lists only the CloudFormation policy. A staff upload to Materials still works.

### 3. Storage access is hand-written IAM and can list every student's files

**Skill:** `aws-amplify` (`references/storage-backend.md`), `securing-s3-buckets`

**Problem.** Amplify's documented way to give a group or a function access to storage is `defineStorage` access rules: `allow.groups([...])` and `allow.resource(fn)`. Both exist in our installed `@aws-amplify/backend` 1.25.1. Instead:

- [amplify/backend.ts:279-320](../amplify/backend.ts#L279-L320) writes group policies by hand. Its `s3:ListBucket` statement (lines 289-292) has no `s3:prefix` condition, so every Instructor and TA can list every key in the bucket, including other students' `private/materials/<identity>/<filename>`. Amplify's generated policies limit list to the allowed prefixes.
- [amplify/backend.ts:187-188](../amplify/backend.ts#L187-L188) grants the tutor Lambda read access with CDK `grantRead` instead of `allow.resource(xaiStudy)`.

**Do.** Move all of this into [amplify/storage/resource.ts](../amplify/storage/resource.ts):

```ts
'private/materials/{entity_id}/*': [allow.entity('identity').to(['read', 'write', 'delete'])],
'class-library/{entity_id}/*': [
  allow.authenticated.to(['read']),
  allow.entity('identity').to(['read']),
  allow.groups(['bank-reviewers']).to(['read', 'write', 'delete']),
],
'rag-index/*':      [allow.resource(xaiStudy).to(['read'])],
'doc-snapshots/*':  [allow.resource(xaiStudy).to(['read'])],
```

Then delete `privateAndClassReadStatements`, `bankReviewerStorageStatements`, the two `Policy` blocks, and the two `grantRead` calls.

Check one thing in the synthesized template. `allow.groups` on `class-library/{entity_id}/*` must still restrict writes to the caller's own folder. If it does not, keep one narrow hand-written write statement for that path only, with a comment that says why. Keep the `s3:prefix` condition on any list grant.

**Done when.** A CDK assertion test shows no `s3:ListBucket` without an `s3:prefix` condition. After deploy, a TA can list class-library and their own private folder, but not another identity's folder.

---

## P1: course-level mismatches students will spot

### 4. Production runs on an Amplify sandbox (epic)

**Skill:** `aws-amplify` (`references/deployment.md`) · **Who:** Sign-off. This creates a new environment and moves live data.

**Problem.** The Amplify docs describe sandboxes as per-developer environments. Production is meant to be a branch deployment (Amplify Hosting, or `npx ampx pipeline-deploy` in CI). Ours:

- The live stack is `amplify-awscertificationstudyhelper-foxtrot-sandbox-1b01be6813`, tagged `amplify:deployment-type=sandbox`. It is deployed with `npm run sandbox:once`.
- Whoever runs that command deploys whatever is in their working tree, committed or not, from whatever branch they are on. There is no record of which commit is live. The observability stack (12 alarms and an SNS topic) went live this way at 15:02 UTC on 2026-12-19, a minute after it was committed.
- `DRAW_TOKEN_SECRET` is a sandbox secret. The docs say branch secrets live in the Amplify console.
- The materials bucket is tagged `aws-cdk:auto-delete-objects=true`. The `RETAIN` policy at [amplify/backend.ts:337-340](../amplify/backend.ts#L337-L340) keeps the bucket, but CDK's auto-delete custom resource empties a bucket when it is removed. Running `ampx sandbox delete` would most likely wipe student uploads.
- `amplify.yml` exists, but it has no `backend` phase and nothing uses it.

**Do.** This needs a written plan before any work. Juniors can do steps 1-3. The instructor runs 4-6.

1. Do item 5 first. A second environment cannot deploy until hard-coded IDs are gone.
2. Add the documented `backend` phase to `amplify.yml`: `npx ampx pipeline-deploy --branch $AWS_BRANCH --app-id $AWS_APP_ID`.
3. Write the migration runbook:
   - Export and import the DynamoDB tables (`BankItem` holds 1,337 reviewed items, so the review work must not be lost) and the S3 objects.
   - Recreate `DRAW_TOKEN_SECRET` as a branch secret.
   - The new user pool needs a new Cognito domain prefix, which means a new ACS URL in the Identity Center SAML app. That is a console edit (see `infra/SAML_APPLICATION.md`).
4. Create the Amplify app, its service role (`AmplifyBackendDeployFullAccess`), and a `staging` branch. Smoke test there.
5. Cut over `main`, then update the Identity Center app's start URL.
6. Retire the `foxtrot` sandbox once the new environment has run clean for one week. Deleting it is a separate sign-off.

**Done when.** `amplify list-branches` shows `main` deployed from a commit, the stack is tagged `amplify:deployment-type=branch`, and nobody runs `sandbox` against production.

### 5. Hard-coded IDs block every second environment

**Skill:** `aws-amplify` (`references/auth-backend.md`, `references/functions-and-api.md`)

**Problem.** These values tie the backend to one stack:

| Where | Value |
|---|---|
| [amplify/backend.ts:72](../amplify/backend.ts#L72) | Cognito domain prefix `foxtrot-cert-study`. Prefixes are unique across AWS, so any other sandbox or branch fails to deploy. |
| [amplify/backend.ts:88](../amplify/backend.ts#L88) | `overrideLogicalId` for the domain |
| [amplify/backend.ts:75](../amplify/backend.ts#L75) | CloudFront redirect URL |
| [amplify/backend.ts:78-79](../amplify/backend.ts#L78-L79), [:134-145](../amplify/backend.ts#L134-L145) | SAML metadata URL, Identity Store ID, account ID |
| [amplify/backend.ts:148-155](../amplify/backend.ts#L148-L155) | User pool ARN `us-east-1_JPz2ebt56` |
| [amplify/functions/xai-study/chatProfile.ts](../amplify/functions/xai-study/chatProfile.ts) | Grok profile ARN (see item 6) |
| [scripts/refresh-doc-snapshots.ts:31](../scripts/refresh-doc-snapshots.ts#L31) | Bucket name. `build-rag-index.mjs` already reads it from `amplify_outputs.json`; do the same here. |

**Do.**
- Replace the user pool ARN grant with the documented auth access rule in [amplify/auth/resource.ts](../amplify/auth/resource.ts): `access: (allow) => [allow.resource(preTokenGeneration).to(['addUserToGroup'])]`. Keep the CDK `addTrigger(..., LambdaVersion.V2_0)` wiring: `defineAuth` triggers have no event-version option, so V2 needs that escape hatch. Add a comment saying so.
- Read the domain prefix, redirect URLs, SAML metadata URL, and Identity Store ID from one per-environment config. Use `process.env` at synth time, with a clear error when a value is missing, like `parseAlarmEmails` does.
- Keep the current values as the `foxtrot` defaults so a production deploy changes nothing.

**Done when.** `cdk diff` against `foxtrot` shows no changes, and a synth with a different prefix succeeds. A pre-token mistake blocks every sign-in, so test sign-in on staging before production.

### 6. Most Bedrock spend has no cost tags

**Skill:** `amazon-bedrock` (`references/cost-tracking.md`)

**Problem.** Our $100 budget counts only resources tagged `Project=aws-cert-study`. The Bedrock skill's recommended way to tag model spend is an application inference profile. Only Grok has one, and it was made by hand outside code. The tutor (Nova Pro since 2026-12-17), bank currency checks (Nova Micro), and embeddings (Titan v2) all call bare foundation-model IDs, so that spend is untagged and the budget cannot see it. December so far: $0.72 tagged and $0.04 untagged. The untagged share will grow now that the tutor runs on Nova Pro.

**Do.**
- In `backend.ts`, create one tagged `AWS::Bedrock::ApplicationInferenceProfile` (CDK `CfnApplicationInferenceProfile`) per model: Nova Pro, Nova Micro, Titan embed v2. Use `copyFrom` the foundation model ARN.
- Pass the profile ARNs to the Lambdas as env vars and scope IAM to the profile plus its underlying model, as the Grok statement does today.
- Bring the Grok profile into code too, or leave it alone. Do not delete the live one without sign-off.
- Update the `ModelId` dimension in [amplify/observability/monitoring.ts:204-217](../amplify/observability/monitoring.ts#L204-L217) to whatever Bedrock reports for profile calls. Check in CloudWatch after deploy.

**Done when.** `aws bedrock list-tags-for-resource` shows both tags on each profile, and after 48 hours Cost Explorer shows Bedrock spend grouped under `Project$aws-cert-study`.

### 7. Tutor Lambda timeout is 6× what AppSync will wait

**Skill:** `aws-serverless` (`references/production.md`: timeout = P99 + buffer)

**Problem.** AppSync stops waiting for a Lambda resolver at about 30 s. [xai-study/resource.ts:20](../amplify/functions/xai-study/resource.ts#L20) sets 180 s "for exam scenarios", but `generateClinicalScenario` now always throws. A slow call keeps running and billing for up to 2.5 minutes after the student has already seen an error.

[callChatModel.ts:58-81](../amplify/functions/xai-study/callChatModel.ts#L58-L81) also races a timer instead of cancelling the request. `currencyValidate.ts` already passes `{ abortSignal }` to `client.send`, which is the SDK v3 way. This was finding 2 in `docs/review-swarm/lambda.md` and is still open.

**Do.** Set `timeoutSeconds: 30`. Pass `{ abortSignal: signal }` to `client.send` in `callBedrockConverse`, and remove the "SDK does not take AbortSignal" comment. Update the 180 s note in `monitoring.ts`.

**Done when.** Live `Timeout` is 30, and the tutor, practice generation, and verify still pass the smoke test.

### 8. AppSync API has no logging

**Skill:** `aws-amplify` (`references/data-backend.md`), `aws-observability`

**Problem.** Live API `erlqn2z4vba5rhr427aix6rir4` has no field logs and no X-Ray. Every student request goes through it, and right now there is no record of resolver errors. `defineData` has a documented `logging` option.

**Do.** In [amplify/data/resource.ts:400-405](../amplify/data/resource.ts#L400-L405), add `logging: { fieldLogLevel: 'error', excludeVerboseContent: true, retention: '1 month' }`. Keep `excludeVerboseContent: true`: student answers and tutor messages must not land in logs.

**Done when.** `aws appsync get-graphql-api` shows `logConfig.fieldLogLevel = ERROR` and `excludeVerboseContent = true`, and the log group carries both tags.

### 9. Static site is built by a CLI script, not infrastructure as code

**Skill:** `cloudfront`, `securing-s3-buckets`, `aws-amplify` (`references/deployment.md`)

**Problem.** [scripts/deploy-web.sh](../scripts/deploy-web.sh) creates the bucket, OAC, distribution, and bucket policy with one-off CLI calls. It stores the IDs in a gitignored `.amplify-hosting/` folder on one laptop. We teach infrastructure as code, so students will notice. Live checks on distribution `E122ZDHYHNKFE3` and bucket `aws-cert-study-foxtrot-web-388691194728`:

- It uses legacy `ForwardedValues` instead of a cache policy.
- It has no response headers policy, so the site sends no security headers.
- Access logging is off.
- 403 and 404 both return `index.html` with status 200, which hides real errors.
- The web bucket has no SSL-only bucket policy statement and no versioning.

**Do.** If item 4 moves to Amplify Hosting, Amplify serves the site and this script is retired, so do that. Otherwise:
- Build a `backend.createStack('hosting')` with `Distribution`, `S3BucketOrigin.withOriginAccessControl`, `CachePolicy.CACHING_OPTIMIZED`, `ResponseHeadersPolicy.SECURITY_HEADERS`, `enforceSSL: true`, versioning, and the two tags.
- Keep the 403/404 SPA fallback only for paths without a file extension. A CloudFront Function can do that.
- Moving off the current distribution is a sign-off, because its URL is registered in Cognito and Identity Center.

**Done when.** The site is served from a distribution defined in code, and `deploy-web.sh` only syncs files and invalidates the cache.

### 10. Terraform state lives on one laptop

**Skill:** Terraform AWS provider docs, then `terraform plan` (per `AGENTS.md`) · **Who:** Sign-off. This moves state.

**Problem.** `infra/terraform.tfstate` is a local file. The course teaches a remote S3 backend with locking, and other cohort projects in this same account already use one: there are several `*-tf-locks` tables. If that laptop is lost, the Identity Center group and budget are unmanaged.

**Do (junior).** Draft a `backend "s3"` block with `use_lockfile = true`. That needs Terraform 1.10 or later, so raise `required_version` in [infra/versions.tf](../infra/versions.tf). Point it at an encrypted, versioned, tagged state bucket. Write the `terraform init -migrate-state` runbook.

**Do (instructor).** Create the bucket and migrate.

**Done when.** `terraform plan` from a fresh clone shows no changes, and the local `.tfstate` files are gone.

---

## P2: correct, but not the way we teach it

### 11. Lambda logs, metrics, and tracing are hand-rolled

**Skill:** `aws-serverless` (`references/lambda.md`, "Powertools and Packaging"), `aws-observability` (`references/tracing.md`)

**Problem.** These functions are TypeScript. Per `AGENTS.md`, do not port them to Python. The course and the serverless skill both use Powertools for AWS Lambda (TypeScript) for logs, metrics, and traces. We built our own version of each:

- JSON logs by hand ([xai-study/handler.ts:39-52](../amplify/functions/xai-study/handler.ts#L39-L52)). All four functions are on the `Text` log format.
- EMF lines written by hand ([amplify/functions/shared/metrics.ts](../amplify/functions/shared/metrics.ts)), with a workaround for the text log format.
- Raw `aws-xray-sdk-core` ([bedrockClient.ts](../amplify/functions/xai-study/bedrockClient.ts)). The observability skill says the X-Ray SDK is in maintenance mode.

This work was committed in `0012d10` and went live at 15:02 UTC on 2026-12-19. It is new, so fix it before other code starts depending on it.

**Do.**
- Set `logging: { format: 'json', level: 'info', retention: '1 month' }` on each `defineFunction`.
- Replace `metrics.ts` with Powertools `Metrics`, `logStudy` with Powertools `Logger`, and the X-Ray wrapper with Powertools `Tracer`.
- Set `POWERTOOLS_SERVICE_NAME`, `POWERTOOLS_METRICS_NAMESPACE=AwsCertStudy`, and `POWERTOOLS_LOG_LEVEL` as env vars (see `AGENTS.md`).
- Keep metric names and the `Function` dimension the same so the 12 alarms keep working.
- Remove the hand-written `xray:Put*` statement ([amplify/backend.ts:236-242](../amplify/backend.ts#L236-L242)) and attach the managed `AWSXRayDaemonWriteAccess` policy instead.

**Done when.** The live `LoggingConfig.LogFormat` is `JSON`, the dashboard still shows tutor latency, and X-Ray shows the Bedrock subsegment.

### 12. Versioned bucket keeps old versions forever

**Skill:** `securing-s3-buckets` (`references/audit-checklist.md`)

**Problem.** Versioning is on for the materials bucket ([amplify/backend.ts:338](../amplify/backend.ts#L338)), but no lifecycle rule ever removes old versions. When a RAG index is pruned, a doc snapshot expires after 21 days, or a student deletes a file, S3 only adds a delete marker and keeps the old data. Storage grows without limit, and a student's "deleted" file is never actually deleted.

**Do.** Add a lifecycle rule with `noncurrentVersionExpiration: Duration.days(30)` and expired-delete-marker cleanup. Leave the 21-day `doc-snapshots/` rule as it is.

**Done when.** `get-bucket-lifecycle-configuration` shows both rules.

### 13. Cognito app client allows password flows nobody should use

**Skill:** `aws-amplify` (`references/auth-backend.md`)

**Problem.** The design is "Identity Center SAML is the only path" ([amplify/auth/resource.ts](../amplify/auth/resource.ts)), and all 8 live users are `EXTERNAL_PROVIDER`. But the app client still allows `ALLOW_USER_SRP_AUTH` and `ALLOW_CUSTOM_AUTH`. Three scripts depend on a native password user that does not exist: [upload-course-context.mjs:261-275](../scripts/upload-course-context.mjs#L261-L275), [smoke-grading.mjs:51-56](../scripts/smoke-grading.mjs#L51-L56), and [reset-dev-progress.mjs:95-107](../scripts/reset-dev-progress.mjs#L95-L107). Creating one to make them work would add a shared-password back door.

**Do.**
- Set `cfnUserPoolClient.explicitAuthFlows = ['ALLOW_REFRESH_TOKEN_AUTH']`.
- Rewrite the three scripts to use the developer's IAM profile with direct S3 and DynamoDB calls, the way `build-rag-index.mjs` and `ingest-question-banks.ts` already do. Remove `INGEST_EMAIL` and `INGEST_PASSWORD` from `.env.example`.

**Done when.** The live client lists only refresh-token auth, hosted sign-in still works on staging, and the scripts run with `AWS_PROFILE=codeplatoon`.

### 14. Remove the `api.x.ai` escape hatch

**Skill:** `aws-amplify` (`references/functions-and-api.md`, "Secrets in plain environment")

**Problem.** [callChatModel.ts:92-132](../amplify/functions/xai-study/callChatModel.ts#L92-L132) still works when `CHAT_PROVIDER=xai`, and it reads `XAI_API_KEY` from a plain env var. The docs say secrets go through `secret()`. Production uses Bedrock with IAM only. This was finding 1 in `docs/review-swarm/lambda.md` and is still open.

**Do.** Delete the xai path, `redactKey`, and the `xai` branch of `resolveChatConfig`. Fix [.env.example](../.env.example): it says "Bedrock OpenAI-compatible Chat Completions", but the code uses the Converse API.

**Done when.** `grep -rn "x.ai\|XAI_API_KEY" amplify/` returns nothing, and the tests pass.

---

## P3: tidy-ups

### 15. SDK clients, `$amplify/env`, Graviton

**Skill:** `aws-amplify` (`references/functions-and-api.md`), `aws-serverless`

- Create AWS clients once, at module level (rule in `AGENTS.md`). [retrieval.ts:349-350](../amplify/functions/xai-study/retrieval.ts#L349-L350) creates a new `S3Client` on every index refresh. [currencyValidate.ts:107-109](../amplify/functions/bank-review/currencyValidate.ts#L107-L109) builds its own Bedrock client instead of using `getBedrockClient`.
- Read env vars with `import { env } from '$amplify/env/<function-name>'` (the docs say SHOULD) instead of `process.env`, for type checking.
- Set `architecture: 'arm64'` on the four functions; the option exists in our installed version. The serverless skill cites about 34% better price-performance on Graviton. There are no native dependencies, but check `pdfjs-dist` and `mammoth` are not bundled into a Lambda first.
- Pin `runtime: 22` on each function so a library upgrade cannot change it silently.

### 16. Cohort report scans whole tables

**Skill:** `amazon-dynamodb`

**Problem.** [cohort-progress/handler.ts:30-87](../amplify/functions/cohort-progress/handler.ts#L30-L87) scans all of `Attempt` and `StudentProfile` on every report, and reads `payloadJson`, the largest attribute, only to decide whether an attempt is official. DynamoDB charges for the full item size read, whatever the projection. That is cheap at 27 attempts but grows with every cohort.

**Do.** When an attempt is saved, write a small `source` attribute (for example `official-bank`). Add a secondary index on it, and query that index instead of scanning. Backfill the existing rows.

---

## For the instructor, not junior tasks

- **Confirm the alarm email today.** The only SNS subscription on `aws-cert-study-foxtrot-alarms` is `PendingConfirmation`, so all 12 alarms currently notify nobody.
- **No CloudTrail trail in this account.** `describe-trails` in `us-east-1` is empty. Bedrock model invocation logging is also off. Both are account-wide, so raise them with the account owner. Student prompts would land in invocation logs, so decide on retention and access first.
- **Curriculum decisions.** These are accepted patterns, but each is different from what we teach:
  - The tutor uses non-streaming Converse behind a custom AppSync mutation. Amplify AI Kit `a.conversation()` (streaming, owner-scoped history) is the Amplify-documented route, and the Bedrock skill recommends ConverseStream for chat UIs.
  - A student-facing tutor with no Bedrock Guardrail.
  - A hand-built vector index in S3 instead of Bedrock Knowledge Bases or S3 Vectors.

  Decide whether to align these, or to document why we did not, so students hear the reason from us first.
