# AWS Certification Study Helper

Multi-tenant practice app for **AWS Certified Cloud Practitioner (CLF-C02)** and **AWS Certified AI Practitioner (AIF-C01)**, built for Code Platoon / AICO Foxtrot students.

**Forked from** [Paramedic Study Buddy](https://github.com/Bigessfour/Paramedic_Study_Buddy) — separate repo, separate AWS account, **no personal xAI API key**.

**Stack:** React (Vite) + TypeScript + shadcn/ui + Tailwind + Syncfusion (Community) + Amplify Gen 2 + Amazon Bedrock (Nova Pro tutor chat, Titan embeddings, tagged Grok profile available) + Terraform glue (Identity Center)

> Study aid only — not a substitute for official AWS training, Skill Builder, or certification exams.

Next cohort pickup guide: [`HANDOFF.md`](./HANDOFF.md). Release tags: [`CHANGELOG.md`](./CHANGELOG.md). Instructor attack surface and review checklist: [`INSTRUCTOR_REVIEW.md`](./INSTRUCTOR_REVIEW.md). How a cohort refreshes official documentation and retargets a moved URL: [`docs/DOC_SNAPSHOTS.md`](./docs/DOC_SNAPSHOTS.md). Current phase status: [`PHASED_WORKFLOW.md`](./PHASED_WORKFLOW.md).

---

## Quality bar (instructor scrutiny)

1. **Validated banks only** — Upstream CCP/AIP CSVs from [aico-instructor-resources](https://github.com/codeplatoon-devops/aico-instructor-resources/tree/main/resources) stay quarantined until currency + curriculum-use audit. Practice draws only `status=valid` items.
2. **Deterministic MC scoring** — Including multi-select (Choose TWO) via set equality ([`shared/grading.ts`](./shared/grading.ts)).
3. **Multi-tenant isolation** — Cognito `sub` ownership on attempts/tutor/flashcards; shared class library is authenticated-read.
4. **SSO** — IAM Identity Center → Cognito (production). No student access keys in the browser.
5. **Bedrock IAM** — Chat/embeddings on the Lambda role in account `388691194728`.
6. **CI** — `npm run ci` runs lint, unit tests, `validate:banks`, and build.

---

## Definition of Done (v1)

1. Student signs in with Code Platoon Identity Center; materials/attempts isolated per user.
2. Validated CLF and AIF bank practice works (including multi-select) with deterministic scores.
3. Contributor CSV path documented; imports land as `pending_review` until validated.
4. Optional AI generate/tutor/grade via Bedrock grounded in approved materials (fail closed).
5. Hosted in the Code Platoon account at the static site URL; Terraform owns IdC app glue.
6. `INSTRUCTOR_REVIEW.md` attack tests pass; no `api.x.ai` in production path.

---

## Local development

```bash
npm install
cp .env.example .env.local   # Syncfusion + optional ingest
# amplify_outputs.json from the Foxtrot Amplify backend (gitignored).
# That stack is the live Cognito, AppSync, and Lambda backend.
# The accidental stephenmckitrick sandbox was deleted on 2026-12-13.
```

The Vite app uses that `amplify_outputs.json`. Pointing local UI at the Foxtrot outputs talks to the live cohort backend.

AWS (Code Platoon only). Confirm the account before any cloud command:

```bash
export AWS_PROFILE=codeplatoon
export AWS_REGION=us-east-1
aws sts get-caller-identity   # must show 388691194728
```

`npm run sandbox:once` updates the live `foxtrot` stack. It is not a private scratch environment. Do not run it from a feature branch. A senior publishes merged backend work. Details: [`HANDOFF.md`](./HANDOFF.md).

```bash
npm run dev
npm test
npm run validate:banks
npm run ci
```

---

## Question banks

| Path                                                                 | Role                                                                                      |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| [`question-banks/SCHEMA.md`](./question-banks/SCHEMA.md)             | CSV contract                                                                              |
| [`question-banks/VALIDATION.md`](./question-banks/VALIDATION.md)     | Audit gate                                                                                |
| [`question-banks/CONTRIBUTING.md`](./question-banks/CONTRIBUTING.md) | Instructor CSV drops                                                                      |
| `question-banks/incoming/`                                           | Contributor uploads → `pending_review`                                                    |
| `question-banks/upstream/`                                           | Quarantine mirrors                                                                        |
| `question-banks/validated/`                                          | Manifests for the audited CLF/AIF banks; live Practice draws from DynamoDB `status=valid` |
| `question-banks/fixtures/`                                           | Unit-test samples only                                                                    |

Upstream mapping: `ccp-questions` → CLF, `aip-questions` → AIF.

---

## Copyright & material use

See [`COPYRIGHT.md`](./COPYRIGHT.md). Do not ingest commercial exam dumps without permission. Prefer instructor-authored and Code Platoon–approved materials.

Class-materials RAG uses a gitignored corpus under `study-materials/` and `course-context/`. Rebuild with `npm run assemble:corpus`, `npm run ingest:course`, `AWS_PROFILE=codeplatoon npm run embed:course`, then `npm run rag:upload`. Keep answer keys and practice-exam labs out. Details: [`HANDOFF.md`](./HANDOFF.md).

---

## Logging, usage, and feature requests

No extra environment variables. These rows use the signed-in Cognito owner. They are not shared across students.

| Surface          | What is stored                                                                                                                                                                                | How to query it                                                                                                                     |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `ErrorLog`       | Route, message, stack or component, user agent, timestamp. The Cognito `code`, `state`, and tokens are removed before save.                                                                   | Owner `ErrorLog.list` in the data API. Crashes before sign-in stay in the browser tab and upload after the next successful sign-in. |
| `UsageEvent`     | `practice_test_generated` (bank and generated tests), `tutor_message_sent`, `flashcard_reviewed`, `scenario_completed`, `review_queue_opened`, `export_clicked`, `feature_request_submitted`. | Owner `UsageEvent.list` in the data API.                                                                                            |
| Feature requests | Title and description at `/requests`, linked from the app shell.                                                                                                                              | The same page lists only that owner's submissions.                                                                                  |

### Observability (backend)

Defined in [`amplify/observability/monitoring.ts`](./amplify/observability/monitoring.ts) and deployed with the backend. `ALARM_EMAILS` (comma-separated) must be exported before `npm run sandbox:once`; synth refuses to build alarms with no recipient. Each address confirms the SNS subscription once.

| Piece       | Where                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Alarms (17) | `aws-cert-study-foxtrot-*`: tutor error rate, chat p99 over 25 s, throttles, 3+ Bedrock timeouts in 5 min; bank error rate, p99 over 15 s, throttles; pre-token errors and p99 over 3 s; cohort report errors; Nova Pro throttles; `staff-group-on-student`; Jeopardy error rate, throttles, auth denied, join failed, and mid-game void. All email SNS topic `aws-cert-study-foxtrot-alarms` on ALARM and OK. Jeopardy alarms exist in the account only after the backend that includes the Jeopardy Lambda is deployed. |
| Dashboard   | CloudWatch dashboard `aws-cert-study-foxtrot`                                                                                                                                                                                                                                                                                                                                              |
| App metrics | Namespace `AwsCertStudy`, dimension `Function`, written as CloudWatch Embedded Metric Format by [`amplify/functions/shared/metrics.ts`](./amplify/functions/shared/metrics.ts): `TutorChatLatencyMs`, `TutorChatTimeout`, `BankDrawLatencyMs`, `CurrencyRejected`, `CurrencyPersistFailed`, `StaffGroupOnStudent`, `StaffGroupAddFailed`, `DirectoryLookupFailed`. No student identifiers. |
| Logs        | 30-day retention on the five Lambda log groups: `xai-study`, `bank-review`, `cohort-progress`, `pre-token-generation`, and `jeopardy`. Lambda console "View CloudWatch logs" opens the current group. Jeopardy logs exist after that function is deployed.                                                                                                                                     |
| Tracing     | X-Ray on the tutor Lambda only; each Bedrock call is its own subsegment.                                                                                                                                                                                                                                                                                                                   |
| Staff panel | `/reports` lists 17 alarms in git, including the five Jeopardy alarms, and the last 8 hours of tutor, bank, sign-in, and Bedrock metrics. The hosted panel still shows the original 12 until the cohort-progress Lambda and frontend are republished with that catalog. The `cohortHealthReport` query is limited to `cohort-reports`. Logs and traces stay in CloudWatch. |

`staff-group-on-student` only detects. Group membership is not revoked on a user type change; remove the group in Cognito when it fires.

To test the email path: `aws cloudwatch set-alarm-state --alarm-name aws-cert-study-foxtrot-tutor-throttles --state-value ALARM --state-reason test`, then set it back to `OK`.

`VITE_SYNCFUSION_LICENSE` is required for Grid, Chart, and Chat UI. `registerLicense` runs at startup from that variable. Vite, `npm run dev`, `npm run build`, `npm run preview`, and `scripts/deploy-web.sh` load the key from the environment, `.env.local`, or `~/.cursor/secrets/syncfusion-license-35`. Local Vite refuses to start without it, and a production bundle without the key fails at boot instead of showing a dismissible trial banner. GitHub Actions may still compile without the key. The hosted site inlines it at build time. Do not commit the key.

---

## Routes

`/dashboard`, `/materials`, `/practice`, `/jeopardy`, `/jeopardy/:sessionId`, `/jeopardy/host`, `/jeopardy/host/:sessionId`, `/history`, `/history/:attemptId`, `/tutor`, `/flashcards`, `/progress`, `/review`, `/bank-review`, `/reports`, `/requests`, `/contact`, `/settings`, `/about`

`/reports` is limited to the Cognito group `cohort-reports`. `/bank-review`, `/jeopardy/host`, and `/jeopardy/host/:sessionId` are limited to `bank-reviewers`. That group is added at sign-in when the Identity Center user type is `Instructor` or `TA`. The validated-bank draw does not include answer keys; scoring returns them after submit. Jeopardy create, join, and play need the Foxtrot backend that includes the Jeopardy operations.
