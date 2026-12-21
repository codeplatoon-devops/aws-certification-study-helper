# AWS Certification Study Helper — Phased Workflow

**Product:** AWS Certification Study Helper for AICO Foxtrot (Code Platoon)
**Tracks:** CLF-C02 (Cloud Practitioner) and AIF-C01 (AI Practitioner)
**Account:** `388691194728` only, profile `codeplatoon`, region `us-east-1`
**Stack:** React + Vite + TypeScript + shadcn/ui + Tailwind + selective Syncfusion + Amplify Gen 2 + Bedrock (Nova Pro tutor chat, Titan embeddings, tagged Grok profile available) + Terraform glue
**Source of tasks:** [`docs/IMPLEMENTATION_PLAN.md`](./docs/IMPLEMENTATION_PLAN.md)
**Next cohort pickup:** [`HANDOFF.md`](./HANDOFF.md)

Paramedic Study Buddy stays a separate repo and a separate AWS account. Do not deploy this app to `570912405222`, and do not reuse its Cognito pool or xAI key.

---

## Definition of Done (v1)

Ship when the checklist in [`README.md`](./README.md) is green. Stop there.

1. A student signs in with Code Platoon IAM Identity Center. Materials and attempts stay isolated per Cognito `sub`.
2. Validated CLF and AIF bank practice works, including multi-select, with deterministic scores.
3. Contributor CSVs are documented and land as `pending_review` until validated.
4. Optional AI generate, tutor, and grade run on Bedrock and stay inside approved materials.
5. The static site is hosted in the Code Platoon account. Terraform owns the Identity Center app glue.
6. [`INSTRUCTOR_REVIEW.md`](./INSTRUCTOR_REVIEW.md) attack checks pass. Production chat does not call `api.x.ai`.

---

## Phase 0 — Fork and rename

**Status:** Done. Ready for Phase 1.

Done when all of the following are true:

- Product name is AWS Certification Study Helper in the package, shell, login, about, and README.
- [`COPYRIGHT.md`](./COPYRIGHT.md) states the Code Platoon material policy.
- `.env.example` and `.cursor/rules/project.mdc` name the `codeplatoon` profile, Bedrock model ids, and no `XAI_API_KEY`.
- `npm run ci` passes on a clean tree (it copies `amplify_outputs.stub.json` only when `amplify_outputs.json` is missing).
- This file no longer instructs anyone to build the paramedic app.

The GitHub remote is the source of truth for this tree. Do not commit `.env.local`, live `amplify_outputs.json`, Terraform state, or `terraform.tfvars`.

---

## Phase 1 — Terraform glue

**Status:** Applied in account `388691194728`. Identity Center group `foxtrot-students` exists and is assigned to the custom SAML app. Monthly budget `aws-cert-study-foxtrot` is $100, filtered to `Project=aws-cert-study`, with alerts to the temporary inbox. See [`infra/SAML_APPLICATION.md`](./infra/SAML_APPLICATION.md).

The budget matches `user:Project$aws-cert-study` only. Amplify stacks receive `Project` and `Cohort` in [`amplify/backend.ts`](./amplify/backend.ts). Both cost allocation tags are Active in account `388691194728`.

The `foxtrot-students` assignment is already applied. Confirm the caller is still `388691194728` before any later `terraform apply`.

---

## Phase 2 — SSO

**Status:** Sign-in works for Identity Center users in `foxtrot-students`. `steve` and `testy` are separate accounts. On 2026-12-13, `testy` did not see `steve`'s attempts, materials, tutor threads, flashcards, or requests. The portal tile returns to `https://dlevq3gifcrp9.cloudfront.net/`.

Already true: Cognito domain `foxtrot-cert-study`, SAML provider `CodePlatoonIDC`, hosted UI callback `http://localhost:5173/`, and public self-signup off. `foxtrot-students` has the cohort students plus staff accounts. Assignment required stays on from the console. Identity Center user type `Instructor` or `TA` receives Cognito group `bank-reviewers` at sign-in; `Student` does not. The login page offers **Sign in with Code Platoon AWS**. Attempts stay owner-scoped. Unauthenticated identities are off.

Order:

1. `npx ampx sandbox --once --identifier foxtrot` with `AWS_PROFILE=codeplatoon`, `AWS_REGION=us-east-1`, and `ALARM_EMAILS` (comma-separated alarm recipients; synth refuses to run without it). Confirm the caller is `388691194728` first. The identifier must be `foxtrot`. Omitting it creates a second Amplify backend stack. This updates the Cognito user pool and domain in Code Platoon.
2. In the Identity Center console, create the custom SAML application using [`infra/SAML_APPLICATION.md`](./infra/SAML_APPLICATION.md). ACS URL is `https://<prefix>.auth.us-east-1.amazoncognito.com/saml2/idpresponse`. Do not assign `foxtrot-students` in the console.
3. Put the application ARN, metadata URL, and issuer into `infra/terraform.tfvars`. `terraform plan` must show only the group assignment. The ARN check rejects any other application.
4. In [`amplify/auth/resource.ts`](./amplify/auth/resource.ts), add the Identity Center SAML provider from that metadata URL, turn on hosted UI, and turn off public self-signup for students.
5. In [`src/pages/LoginPage.tsx`](./src/pages/LoginPage.tsx), make **Sign in with Code Platoon AWS** the student path via `signInWithRedirect`. [`src/auth/AuthProvider.tsx`](./src/auth/AuthProvider.tsx) already handles that redirect result. Keep email/password as a local fallback until the redirect works.
6. Confirm attempts, tutor threads, and flashcards stay owner-scoped by Cognito `sub`. Unauthenticated identities stay off.
7. Run `/code-review` on the federation before any student uses it.

**Done when:** A Foxtrot user can sign in through Identity Center, land in this app, and see only their own data.

## Phase 3 — Bedrock chat

**Status:** Done on 2026-12-12. Ready for Phase 4.

Chat uses the Lambda role and application inference profile `aws-cert-study-foxtrot-grok` (`Project=aws-cert-study`, `Cohort=foxtrot`). No personal xAI key in this product. The `CHAT_PROVIDER=xai` escape hatch is not the Foxtrot path. The Foxtrot backend Lambda calls that profile. A three-question generate, verify, and grade smoke passed on 2026-12-12.

## Phase 4 — Domain retarget

**Status:** Done. Practice and the dashboard offer CLF-C02 (4 domains) and AIF-C01 (5 domains) from the public exam guides. The Cycle 17 paramedic calendar stays in the repo and stays hidden (`COHORT_SCHEDULE_VISIBLE` is off). A dated Foxtrot calendar was not added.

Already done: the EMS Systems Act supplement is not injected by the tutor, the study Lambda, or the course-pack ingest. Sample paramedic notes are gone. Empty materials tell the student to add files on Materials. Scenario prompts and labels are exam scenarios. The GraphQL mutation name `generateClinicalScenario` is unchanged.

## Phase 5 — Question banks and corpus

**Status:** Bank review is complete. Every ingested CLF and AIF item is `valid`, `needs_edit`, or `retire`. Practice bank mode draws only `status=valid`. Reviewers use Cognito group `bank-reviewers` on Validate bank. That group is granted at sign-in when the Identity Center user type is `Instructor` or `TA`. Students keep the student screens.

Upstream mirrors stay in gitignored `question-banks/upstream/`. Contributor CSVs follow [`question-banks/SCHEMA.md`](./question-banks/SCHEMA.md). AI mode uses an approved CLF/AIF corpus, separate from the banks.

## Phase 6 — Hosting and cohort gate

**Status:** Two deploy paths, both in account `388691194728`.

The static site is `https://dlevq3gifcrp9.cloudfront.net` (distribution `E122ZDHYHNKFE3`, bucket `aws-cert-study-foxtrot-web-388691194728`). `scripts/deploy-web.sh` publishes that frontend only and refuses a build without `VITE_SYNCFUSION_LICENSE`. CloudFront does not update Cognito, AppSync, or Lambda.

The live cohort API is stack `amplify-awscertificationstudyhelper-foxtrot-sandbox-1b01be6813`. Checked 2026-12-21: `UPDATE_COMPLETE` after the Jeopardy publish. That stack is Cognito, AppSync, the study, bank, cohort, and Jeopardy Lambdas, and DynamoDB. It is the backend students already use, not a disposable copy. Update it with `npx ampx sandbox --once --identifier foxtrot` after `aws sts get-caller-identity` shows `388691194728`. The identifier must stay `foxtrot`.

The Cognito app client accepts `https://dlevq3gifcrp9.cloudfront.net/` and `http://localhost:5173/`. Its only provider is `CodePlatoonIDC`. Bank review calls require `bank-reviewers`. A signed-in pass is in [`SMOKE_TEST.md`](./SMOKE_TEST.md). The cross-read and cohort gate are in [`FIT_FOR_BUSINESS.md`](./FIT_FOR_BUSINESS.md).

Instructors accepted [`FIT_FOR_BUSINESS.md`](./FIT_FOR_BUSINESS.md) on 2026-12-17. The live study Lambda has `CHAT_PROVIDER=bedrock`. Tutor chat uses Nova Pro. It does not call `api.x.ai`.

Jeopardy Mode is live on the Foxtrot backend and hosted frontend as of 2026-12-21. Host create, lock, reveal, and staff join refusal passed. A `Student` join-and-submit pass is still open. See [`SMOKE_TEST.md`](./SMOKE_TEST.md).

---

## Working rules

- One phase at a time. If scope starts to grow, stay in the current phase.
- Confirm the caller identity before any cloud change.
- Prefer `npx ampx sandbox --once --identifier foxtrot`. No always-on EC2, NAT, or RDS.
- Syncfusion license and any credentials stay in env or local secrets files. Do not commit them.
- Study aid only. Unvalidated banks and unofficial exam dumps stay out of student Practice.
