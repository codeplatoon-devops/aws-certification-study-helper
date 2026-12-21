---
name: AWS Cert Study Fork
overview: "Fork Paramedic Study Buddy into an AWS Certification practice helper for Foxtrot/Code Platoon: Amplify Gen 2 in account 388691194728, IAM Identity Center SSO via Cognito, Bedrock Grok (no personal xAI), Terraform for account glue, dual CLF + AIF tracks, plus validated CCP/AIP question banks from aico-instructor-resources and CSV contributor ingest."
todos:
  - id: phase-0-fork
    content: Fork repo, rename product, strip Paramedic/MedMaster/xAI env contracts
    status: completed
  - id: phase-1-tf-glue
    content: "Terraform in codeplatoon: foxtrot-students group, tag-filtered budget, SAML app deferred to console"
    status: completed
  - id: phase-2-sso
    content: Amplify Cognito + Identity Center federation; AuthProvider redirect login
    status: completed
  - id: phase-3-bedrock
    content: Replace callXai with Bedrock Grok Chat Completions + IAM; remove XAI secret
    status: completed
  - id: phase-4-domain
    content: Retarget prompts, scenarios, CLF/AIF scope UX, Foxtrot schedule
    status: completed
  - id: phase-5-banks
    content: Audit aico-instructor-resources CCP/AIP CSVs; validated bank + Practice bank mode
    status: completed
  - id: phase-5b-csv
    content: Document contributor CSV schema; import/merge pipeline with validation status
    status: completed
  - id: phase-5c-rag
    content: Ingest approved CLF/AIF study corpus; shared ClassMaterial + rag-index for AI mode
    status: pending
  - id: phase-6-ship
    content: Hosting callbacks, smoke SSO+bank+AI practice, code-review auth/IAM/chat adapter
    status: completed
isProject: false
---

# AWS Certification Study Helper — Implementation Plan

> **For agentic workers:** Implement task-by-task after plan approval. Keep Paramedic Study Buddy untouched; all work happens in a new fork/repo.

**Current pickup guide:** [`HANDOFF.md`](../HANDOFF.md). Phase status below is historical. Several front-matter todos stayed `pending` after the work landed. [`PHASED_WORKFLOW.md`](../PHASED_WORKFLOW.md) is the status record used during the build.

**Goal:** Ship a multi-tenant AWS Certification practice SPA (Cloud Practitioner + AI Practitioner) for Code Platoon / Foxtrot students who sign in with their existing IAM Identity Center credentials.

**Architecture:** Fork the React + Amplify Gen 2 Study Buddy stack into Code Platoon account `388691194728` (`codeplatoon`, typically `us-east-1`). Replace email/password Cognito with **IAM Identity Center → Cognito User Pool federation (SAML)**. Replace personal `api.x.ai` with **Bedrock Chat Completions (Grok 4.7 via `us.xai.grok-4.7`)**. Practice has two sources: (1) **validated curated banks** from [aico-instructor-resources/resources](https://github.com/codeplatoon-devops/aico-instructor-resources/tree/main/resources) (`ccp-questions` → CLF, `aip-questions` → AIF) plus instructor CSV contributions; (2) optional **Bedrock RAG generation** grounded in approved study materials. Keep owner-scoped Amplify Data models and shared class library. Use **Terraform only for account glue**—not a full Amplify rewrite.

**Tech Stack:** React/Vite/TS, shadcn/ui, Amplify Gen 2 (Auth/Data/Storage/Function), Bedrock (Titan embeddings; tutor chat is Nova Pro, tagged Grok profile available), Terraform (Identity Center + account policies), CSV question packs, S3/CloudFront hosting via Amplify.

**Defaults locked from decisions:** Auth = Identity Center SSO (1A). Infra = Amplify Gen 2 + Terraform glue (2A). Cert tracks = **CLF-C02 (CCP bank)** and **AIF-C01 (AIP bank)**.

## Global Constraints

- Never mutate the Mallorie Paramedic production/sandbox or its `XAI_API_KEY`.
- Deploy only after `aws sts get-caller-identity --profile codeplatoon` shows `388691194728`.
- No long-lived student access keys in the browser; SSO only.
- Isolation key remains Cognito `sub` (federated users still get a Cognito `sub`).
- xAI personal API stays off this product; chat via Bedrock IAM on the Lambda role.
- Prefer `ampx sandbox --once` / Amplify Hosting; avoid always-on EC2/NAT/RDS.
- Study aid disclaimer; no pirate exam dumps. Curated banks ship only after **validation** (currency vs current exam guides + confirm curriculum still uses them).
- Contributor CSVs must match the published schema and pass the same validation gate before students see them.

---

## Target architecture

```mermaid
flowchart LR
  student[StudentBrowser]
  idc[IAM_Identity_Center]
  cognito[Cognito_User_Pool]
  spa[Amplify_Hosted_SPA]
  appsync[AppSync_Data]
  lambda[study_Lambda]
  bedrock[Bedrock_Grok_and_Titan]
  s3rag[S3_rag_index_and_materials]
  ddb[DynamoDB_owner_models]

  student -->|SSO_login| idc
  idc -->|SAML| cognito
  student --> spa
  spa -->|Cognito_JWT| appsync
  appsync --> lambda
  appsync --> ddb
  lambda --> bedrock
  lambda --> s3rag
  spa --> s3rag
```

Terraform owns: Identity Center SAML application, assignment to Foxtrot groups, optional Bedrock enablement / SCPs / budget alarms. Amplify Gen 2 owns: Cognito pool + app client (OIDC/SAML IdP config wired to IdC metadata), AppSync schema, Storage, study Lambda, hosting.

---

## Phase 0 — Fork and rename (no cloud yet)

- Create new GitHub repo from [Paramedic_Study_Buddy](https://github.com/Bigessfour/Paramedic_Study_Buddy) (do not push Paramedic secrets/`amplify_outputs.json`).
- Rename product strings: package name, [AppShell](src/components/layout/AppShell.tsx), login/about/README → **AWS Certification Study Helper** (or agreed Foxtrot name).
- Replace [COPYRIGHT.md](COPYRIGHT.md) / About MedMaster content with AWS + Code Platoon material policy.
- New `.cursor/rules` / env example: `codeplatoon` profile, Bedrock chat model IDs, no `XAI_API_KEY`.

## Phase 1 — Terraform glue (Code Platoon account)

New `infra/` (Terraform) in the fork, profile `codeplatoon`, region `us-east-1` (confirm with class standard):

- IAM Identity Center **custom SAML application** for the study helper. `CreateApplication` cannot create SAML apps, so the application is a console step after the Cognito domain exists. ACS URL is `https://<prefix>.auth.us-east-1.amazoncognito.com/saml2/idpresponse` (not `/oauth2/idpresponse`). See `infra/SAML_APPLICATION.md`.
- Assign the `foxtrot-students` group to that application. Do not assign `accenture-devs` or `accenture-admin`.
- IAM / Bedrock: ensure account can invoke `us.xai.grok-4.7` (and Titan embed); document model access enablement if console step required.
- Cost guardrails: budget + tag `Project=aws-cert-study`, `Cohort=foxtrot`. The budget matches `Project` only, and only after that cost allocation tag is active. Amplify tags are set in `amplify/backend.ts` and apply on the next Amplify backend deploy.
- SAML metadata URL and issuer are Phase 2 outputs. They stay empty until the console application exists.

## Phase 2 — Amplify Gen 2 in Code Platoon + SSO auth

- Point Amplify backend deploy at `codeplatoon` (via `ampx sandbox` or branch hosting)—separate from personal `570912405222`.
- After the Cognito domain exists, create the custom SAML application in the console using [`infra/SAML_APPLICATION.md`](../infra/SAML_APPLICATION.md). Do not assign `foxtrot-students` in the console. Set `saml_application_arn`, `saml_metadata_url`, and `saml_issuer_url`, then let Terraform assign the group.
- Extend [amplify/auth/resource.ts](amplify/auth/resource.ts): keep Cognito User Pool; add Identity Center as SAML IdP using the metadata URL; hosted UI / managed login; disable public self-signup (or leave email login off for students).
- Update [AuthProvider](src/auth/AuthProvider.tsx) + Login UI: primary CTA **Sign in with Code Platoon AWS** via `signInWithRedirect` (Amplify). `AuthProvider` already branches on `signInWithRedirect`. Email/password on [LoginPage](src/pages/LoginPage.tsx) stays a local fallback until that redirect is the student path.
- Confirm multi-tenant: materials/attempts still `allow.owner()` keyed by Cognito `sub` ([amplify/data/resource.ts](amplify/data/resource.ts)).
- Identity Pool remains for S3; unauthenticated identities stay off ([amplify/backend.ts](amplify/backend.ts)).
- Run `/code-review` on the federation before inviting students.

## Phase 3 — Bedrock chat adapter (drop personal xAI)

- Refactor `callXai` in [amplify/functions/xai-study/handler.ts](amplify/functions/xai-study/handler.ts) → `callChatModel` using Bedrock OpenAI-compatible Chat Completions (`bedrock-runtime` … `/openai/v1`). Invoke Grok through an application inference profile tagged `Project=aws-cert-study` so the Phase 1 budget can see that spend. The system profile `us.xai.grok-4.7` does not accept cost allocation tags.
- Remove `XAI_API_KEY` secret from [resource.ts](amplify/functions/xai-study/resource.ts); expand Lambda IAM beyond Titan to Grok inference-profile ARNs.
- Preserve `response_format: json_object` + existing `parseJsonObject` fallback; retune `GEN_BATCH` / timeouts for reasoning latency.
- Rename function/env for clarity (`study-ai`) when low-risk; GraphQL mutation names can stay initially to limit UI churn.
- Smoke: generate → verify → grade one small quiz.

## Phase 4 — Domain retarget (cert pedagogy)

- Sweep prompts in handler: paramedic/clinical/Navigate2 → AWS cert educator grounded in uploaded corpus; `criticalError` → unsafe/incorrect exam guidance (not clinical).
- Clinical scenario mode → **architecture / exam scenario** (same generate→verify loop).
- Scope UX: cert track **CLF | AIF** + domain/task-statement hints; extend or complement [shared/chapters.ts](shared/chapters.ts) / [topics.ts](src/lib/topics.ts) for domains (e.g. AIF Domain 1–4).
- Replace Cycle 17 schedule with Foxtrot cohort calendar JSON shape already used by [schedule.ts](src/lib/schedule.ts).
- Remove paramedic sample-context fallbacks; empty state directs students to class library.

## Phase 5 — Curated question banks (primary practice source)

**Upstream source (already CSV):** [codeplatoon-devops/aico-instructor-resources/resources](https://github.com/codeplatoon-devops/aico-instructor-resources/tree/main/resources)

| Path                                                  | Track mapping            | Notes                    |
| ----------------------------------------------------- | ------------------------ | ------------------------ |
| `resources/ccp-questions/chunked_ccp_questions_*.csv` | CLF / Cloud Practitioner | 20 chunk files + `test/` |
| `resources/aip-questions/aip.csv`                     | AIF / AI Practitioner    | Single pack              |

**Observed schema (keep as contributor contract):**

`question_number,question,correct_choices,incorrect_choices,metadata,explanations,tags`

- `correct_choices` / `incorrect_choices` are JSON arrays (supports multi-select “Choose TWO”).
- `metadata` often includes `source` (e.g. `pe-01`).
- `tags` service/topic labels (e.g. `ec2`, `shared-responsibility-model`).

### 5a — Validate currency and current use (gate before ship)

Do **not** expose the raw upstream CSVs to students until this gate passes:

1. **Current use audit:** Search AICO curriculum / Foxtrot docs / instructor README for references to `ccp-questions`, `aip-questions`, or these CSV paths. Record which cohorts still assign them, last update date, and owners. If unused or superseded, mark bank `deprecated` or replace source.
2. **Exam-guide currency:** Spot-check and systematically flag items against current **CLF-C02** and **AIF-C01** exam guides (retired services, renamed products, wrong Shared Responsibility / billing / AI service facts). Status per item: `valid` | `needs_edit` | `retire`.
3. **Multi-select support:** Practice UI today is largely single-best-answer (`correctIndex`). Either (a) add multi-select scoring for bank mode, or (b) filter multi-answer items out of v1 bank draws and track them as `needs_multi_select`. Prefer (a) for CCP fidelity—many items are Choose TWO.
4. **Publish validated pack** into the fork under e.g. `question-banks/clf/` and `question-banks/aif/` (or S3 class library JSON) with a `validation.json` manifest (`source_commit`, `validated_at`, `validator`, counts by status).
5. **Practice bank mode:** New Practice path that samples from the validated bank by track + tags/domain—deterministic scoring (no Bedrock required for MC). Keep AI generate/tutor as secondary mode for weak topics / written answers.

### 5b — Contributor CSV ingest

- Publish **CSV template + docs** matching the schema above (plus optional columns: `cert`=`clf|aif`, `domain`, `contributor`, `license_note`).
- Instructors/TAs drop files into `question-banks/incoming/` (or upload via a restricted Materials/admin path).
- Import script: parse → normalize → run automated checks (4 options preferred, non-empty stem, parseable arrays) → set status `pending_review`.
- Human/TA review (same currency checklist) → merge into validated bank; reject dumps / copyrighted third-party banks without permission.
- Attribution: store `contributor` + source in metadata; About page notes study-aid + contributor policy.

### 5c — Study corpus + RAG (AI mode)

- Approved study materials only (exam guides excerpts allowed under policy, instructor notes, Foxtrot decks)—separate from MC banks.
- Reuse ingest → embed (Titan) → `rag:upload` → `ClassMaterial` from [README.md](README.md).
- Tag corpora `clf/` / `aif/` for retrieval filters.
- Dashboard “Study now” wired to Foxtrot schedule; deep-link bank practice for today’s cert focus.

```mermaid
flowchart TB
  upstream[aico_instructor_resources_CSVs]
  contrib[Contributor_CSVs]
  validate[Validate_currency_and_use]
  bank[Validated_question_banks]
  practice[Practice_bank_mode]
  rag[RAG_study_corpus]
  aiMode[Practice_AI_generate_Tutor]

  upstream --> validate
  contrib --> validate
  validate --> bank
  bank --> practice
  rag --> aiMode
```

## Phase 6 — Hosting, cohort hard-gates, DoD

- Amplify Hosting URL for Foxtrot; callback/logout URLs registered on Cognito + IdC app (Terraform update).
- Restrict app access to assigned IdC group; document TA onboarding + CSV contribution workflow.
- Smoke checklist adapted from [SMOKE_TEST.md](SMOKE_TEST.md): SSO login; bank practice CLF + AIF; isolated attempts; optional AI generate/tutor on Bedrock; no `api.x.ai` calls.
- After SSO + Bedrock adapter + bank loader land, run **/code-review** on auth federation, IAM, CSV import, and `callChatModel` before cohort invite.

---

## Out of scope (v1)

- Full Terraform rewrite of AppSync/Lambda/DynamoDB.
- Personal xAI billing for this product.
- Overwriting the Paramedic repo or sharing its Cognito pool.
- Official AWS exam delivery / proctoring.
- Shipping unvalidated upstream CSVs or unverified third-party dump packs.

## Success criteria

1. Foxtrot student signs in with Identity Center only and never sees Mallorie’s xAI key path.
2. Per-student attempts/tutor/flashcards isolated by Cognito `sub`; class library shared read.
3. Validated CCP→CLF and AIP→AIF banks are available in Practice after currency/use audit; unvalidated items are not shown.
4. Instructors can contribute questions via documented CSV; imports land as `pending_review` until validated.
5. Optional AI generate/tutor/grade runs on Bedrock in `388691194728`.
6. Terraform applies IdC app + assignments; Amplify owns the app runtime.
