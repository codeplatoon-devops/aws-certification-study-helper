# Cohort handoff

This is the pickup guide for the next AICO cohort. Read it before you change AWS, Terraform, or the live site.

Study aid only. This is not official AWS exam content, and practice scores are not grades.

## What this product is

AWS Certification Study Helper is a multi-tenant practice app for **CLF-C02** and **AIF-C01**. Foxtrot students sign in with Code Platoon IAM Identity Center. Staff review the question bank, run weekly quizzes, host Jeopardy, and read cohort reports.

The live site is `https://dlevq3gifcrp9.cloudfront.net`. Students open it from the Identity Center portal tile, not by creating a new account.

## Two GitHub remotes

| Remote | Repository | Role |
| --- | --- | --- |
| `origin` | `Bigessfour/aws-certification-study-helper` | Day-to-day pull requests and CI |
| `codeplatoon` | `codeplatoon-devops/aws-certification-study-helper` | Cohort copy. Tagged releases live here |

A release is a git tag on the cohort copy. `v1.0.0` points at `78bda3f`. `v1.1.0` is the handoff and Jeopardy release. `v1.2.0` adds weekly quizzes, Jeopardy tournaments, and exam review fixes. Keep `rollback/pre-docs-merge-2026-12-21` at `8ebcc5b` if `main` must return to the pre-handoff Jeopardy merge.

Do not treat a merge to `origin/main` as a live deploy. The frontend and the backend are separate publishes. See [Deploy](#deploy).

## Accounts you must not mix

| Account | Profile | Use |
| --- | --- | --- |
| `388691194728` | `codeplatoon` | This product. Region `us-east-1` |
| `570912405222` | `steve` | Personal Paramedic account. Do not deploy this app there |

Before any cloud command:

```bash
export AWS_PROFILE=codeplatoon
export AWS_REGION=us-east-1
aws sts get-caller-identity   # Account must be 388691194728
```

## Access a new cohort needs

You cannot pick this project up from git alone. Someone who already has these must hand them over:

1. Membership that can assume the `codeplatoon` AWS profile in account `388691194728`.
2. Write access to `codeplatoon-devops/aws-certification-study-helper`.
3. The Syncfusion Community license for the `35.x` packages. Put it in `.env.local` as `VITE_SYNCFUSION_LICENSE`, or keep it in `~/.cursor/secrets/syncfusion-license-35`. Vite loads either source and refuses to start without a key. Do not commit it.
4. A copy of `amplify_outputs.json` from the live Foxtrot backend. That file is gitignored. CI uses `amplify_outputs.stub.json` instead.
5. The current `ALARM_EMAILS` list. Backend synth refuses to run without at least one recipient. Each address must confirm the SNS subscription once.
6. The gitignored `infra/terraform.tfvars` inbox, or a new Code Platoon budget inbox. Terraform state is still local until [docs/runbooks/terraform-remote-state.md](docs/runbooks/terraform-remote-state.md) is approved.
7. `DRAW_TOKEN_SECRET` already lives on the live bank Lambda as an Amplify sandbox secret. Set it only with `npx ampx sandbox secret set DRAW_TOKEN_SECRET --identifier foxtrot`. Do not put it in a `VITE_` variable.

Identity Center user type `Instructor` or `TA` receives Cognito groups `bank-reviewers` and `cohort-reports` at the next sign-in. `Student` does not.

## Local setup

Node 22 is what CI uses.

```bash
npm install
cp .env.example .env.local
# Fill VITE_SYNCFUSION_LICENSE, or keep the key in ~/.cursor/secrets/syncfusion-license-35.
# Place the live amplify_outputs.json in the repo root.
npm run ci
npm run dev
```

`npm run ci` runs lint, unit tests, `npm run validate:banks`, and the production build.

The Vite app talks to whatever backend `amplify_outputs.json` names. A local UI pointed at the live Foxtrot outputs is using the cohort backend.

## Do not replace production by accident

The live cohort API is the Amplify sandbox stack `amplify-awscertificationstudyhelper-foxtrot-sandbox-1b01be6813`. The identifier must stay `foxtrot`.

`npm run sandbox` and `npm run sandbox:once` update that live stack. They are not a private scratch environment. Do not run them from a feature branch. Do not run `ampx sandbox delete` on `foxtrot`. The materials bucket is tagged for auto-delete.

Moving production off the sandbox is a signed-off cutover: [docs/runbooks/migrate-off-sandbox.md](docs/runbooks/migrate-off-sandbox.md).

## Architecture

```text
Student browser
  -> Identity Center SAML
  -> Cognito (provider CodePlatoonIDC)
  -> CloudFront static site
  -> AppSync
       -> DynamoDB owner models and the validated bank
       -> Lambda: xai-study, bank-review, cohort-progress, jeopardy, weekly-quiz, weekly-quiz-generate, pre-token-generation
       -> Bedrock: Nova Pro tutor chat, Nova Micro currency check, Titan embeddings
  -> S3 materials: private/<identity>/, class-library/, rag-index/, doc-snapshots/
```

Terraform in `infra/` owns Identity Center group glue and the `$100` budget. Amplify Gen 2 owns Cognito, AppSync, Lambda, Storage, and the data plane. CloudFront is the static site only. `scripts/deploy-web.sh` publishes the frontend and does not update Cognito, AppSync, or Lambda.

Chat uses the Lambda role. There is no personal xAI key in this product. The tutor model is `amazon.nova-pro-v1:0` because Grok 4.7 missed the AppSync deadline on 2026-12-17. The Grok profile is still `aws-cert-study-foxtrot-grok`.

Isolation key is Cognito `sub`. Client filters are not enough. Attempts, tutor threads, flashcards, error logs, usage events, and feature requests stay owner-private. The class library is authenticated-read.

## Where to work in the tree

| Path | What it is |
| --- | --- |
| `src/` | React pages, auth, Jeopardy UI |
| `shared/` | Grading, bank parsing, Jeopardy rules |
| `amplify/` | Auth, data, storage, Lambdas, alarms |
| `infra/` | Terraform glue and the SAML console steps |
| `question-banks/` | CSV contract, validation, contributor drops |
| `scripts/` | Bank ingest, docs refresh, RAG index, web deploy |
| `docs/` | Snapshots, runbooks, alignment to-do |

Instructor review checklist: [INSTRUCTOR_REVIEW.md](INSTRUCTOR_REVIEW.md). Official-docs refresh: [docs/DOC_SNAPSHOTS.md](docs/DOC_SNAPSHOTS.md). Official exam-guide and scoring facts: [docs/EXAM_FACTS.md](docs/EXAM_FACTS.md). Open AWS teaching gaps: [docs/AWS_ALIGNMENT_TODO.md](docs/AWS_ALIGNMENT_TODO.md). That list was written on 2026-12-19. Re-check each item against current code and the live account before you start it. Several code fixes landed after that review and still need a live read-back.

## Student and staff routes

Signed-out study routes return to `/login`. `/signup` stays closed.

Students: `/dashboard`, `/materials`, `/practice`, `/quiz`, `/quiz/history`, `/quiz/:releaseId`, `/jeopardy`, `/jeopardy/:sessionId`, `/jeopardy/tournament/:id`, `/tutor`, `/flashcards`, `/progress`, `/review`, `/history`, `/requests`, `/contact`, `/settings`, `/about`.

Staff with `bank-reviewers`: `/bank-review`, `/quiz/manage`, `/jeopardy/host`, `/jeopardy/host/:sessionId`, `/jeopardy/tournament`.

Staff with `cohort-reports`: `/reports`.

Jeopardy draws only `status=valid` bank items that are not quarantined. The session host and co-hosts cannot join their own game as a player; other instructors and TAs may join as players.

## Question banks

Upstream CCP and AIP CSVs stay quarantined until they pass the currency and curriculum-use gate. Practice draws only `valid` items. Contributor files must match [question-banks/SCHEMA.md](question-banks/SCHEMA.md) and land as `pending_review`.

Do not re-run upstream ingest with `--write --reset-reviews` during a live cohort unless you intend to send every item back to `pending_review`. `--incoming --write --upsert` keeps staff repairs and review data for unchanged questions. See [question-banks/CONTRIBUTING.md](question-banks/CONTRIBUTING.md).

A full exam needs 65 questions with a currency pass from the last 180 days. Draws check more on demand, but a track with few checked questions can refuse full exams. A rejected check quarantines the question. Staff clear it under Flagged only on `/bank-review`. `npm run quality:banks` writes a local report to `question-banks/quality-reports/dry-run.md`.

At the start of a cohort, refresh official documentation snapshots. Page text under `doc-snapshots/` expires after 21 days. Procedure: [docs/DOC_SNAPSHOTS.md](docs/DOC_SNAPSHOTS.md). Re-check the CLF-C02 and AIF-C01 exam guides and scoring pages, then update `shared/examFacts.ts`. Procedure: [docs/EXAM_FACTS.md](docs/EXAM_FACTS.md). Then rebuild the class-materials RAG index from the gitignored corpus (`study-materials/` → `course-context/`). Do not commit lesson bodies.

```bash
export AWS_PROFILE=codeplatoon
export AWS_REGION=us-east-1
aws sts get-caller-identity   # 388691194728
npm run docs:refresh
npm run assemble:corpus
npm run ingest:course
npm run embed:course
npm run verify:embedding
npm run rag:index
npm run rag:upload
```

On 2026-12-21 the live index was published to `s3://amplify-awscertifications-studymaterialsbuckete077-5cfmkdpn79pe/rag-index/manifest.json` (708 chunks, Titan Embed Text v2, 100% coverage). The corpus is official AWS snapshot text from that day, `shared/officialKnowledge.json` facts, and Week 05/06 lesson markdown from `CodePlatoon/aico` `main` at `fddacbe31eb81409addc1304714c802f8a224c83`. Answer keys, practice-exam labs, and CSVs stayed out. Rollback is delete or replace the `rag-index/` objects. If the manifest is absent, the tutor falls back to official AWS docs and keyword search.

## Deploy

Confirm the caller is `388691194728` first.

Frontend only:

```bash
export VITE_SYNCFUSION_LICENSE=...   # required; the script refuses an empty key
npm run deploy:web
```

Hard-refresh a signed-in browser after that publish.

Backend, after the change is on `main` and a senior is ready to update the live cohort stack:

```bash
export ALARM_EMAILS=you@example.com
npx ampx sandbox --once --identifier foxtrot
```

Then read the stack back: status, physical id, and tags `Project=aws-cert-study` and `Cohort=foxtrot`. A process exit code of 0 is not success if CloudFormation shows `CREATE_FAILED` or `ROLLBACK_COMPLETE`.

Jeopardy create, join, and play need the Jeopardy Lambda, tables, and AppSync operations on the live stack. A frontend publish alone is not enough.

Publish the backend before the frontend when the schema changes. On 2026-12-21 that backend and the hosted frontend were published from `v1.1.0`. Host create, lock, reveal, and staff join refusal passed. A `Student` join-and-submit pass is still open. See [SMOKE_TEST.md](SMOKE_TEST.md).

If a later publish breaks the live site, restore the frontend from `s3://aws-cert-study-foxtrot-web-388691194728-rollback-20261221/`. The `pre-v1.2.0/` prefix there holds the frontend from before `v1.2.0`, and `rollback/pre-v1.2.0-2026-12-30` is the matching backend commit. Older git rollback points are `v1.0.0` and `rollback/pre-docs-merge-2026-12-21`. Backend rollback is a new `sandbox:once` from the chosen git tag, not an automatic CloudFormation undo.

## Observability

Dashboard: `aws-cert-study-foxtrot`. Alarm topic: `aws-cert-study-foxtrot-alarms`. Alarm names use the prefix `aws-cert-study-foxtrot-`.

Git defines 27 alarms: tutor, bank, pre-token, staff-group, cohort-report, Bedrock, Jeopardy, and weekly quiz generation and submit. All 27 were live on 2026-12-30.

`/reports` lists the same 27 alarms. Logs and traces stay in CloudWatch.

## Start of a later cohort

1. Get the access list above.
2. Confirm the AWS caller and both remotes.
3. Run `npm run ci`.
4. Refresh doc snapshots and rebuild the class-materials RAG index.
5. Sign in as a `Student` and as a `TA`. Confirm isolation, bank draw, tutor semantic retrieval, and staff screens.
6. Run the Jeopardy checks in [SMOKE_TEST.md](SMOKE_TEST.md). Host create, lock, reveal, and staff join refusal passed on 2026-12-21. A `Student` join-and-submit pass is still open.
7. Read [FIT_FOR_BUSINESS.md](FIT_FOR_BUSINESS.md) and [SMOKE_TEST.md](SMOKE_TEST.md). Those files are dated evidence, not a substitute for a fresh pass.
8. Do not invite students until an instructor accepts the current evaluation.

## What is not finished

- Production still runs on the `foxtrot` Amplify sandbox.
- Terraform state still lives on one laptop until the remote-state runbook is approved.
- Jeopardy is live on the Foxtrot backend and hosted frontend. A `Student` join-and-submit smoke pass is still open.
- The bank quality pass checks structure and citations only. The planned two-model review is not built. 65 AIF expansion questions have no official source citation.
- Weekly quizzes have no recorded live staff-to-student smoke pass yet.
- The class-materials RAG index was uploaded on 2026-12-21. A signed-in Student/staff browser smoke of tutor retrieval is still open. Snapshot page text under `doc-snapshots/` still expires after 21 days; the RAG index keeps the frozen 2026-12-21 copy until the next rebuild. Week 05/06 lesson wording can lag current AWS product names; official snapshots and `officialKnowledge.json` stay the authority when they disagree.
- [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) is the original fork plan. Use this file and [PHASED_WORKFLOW.md](PHASED_WORKFLOW.md) for current status.

## Release notes

Tagged history is in [CHANGELOG.md](CHANGELOG.md).
