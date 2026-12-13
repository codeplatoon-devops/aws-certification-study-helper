# Instructor review guide

This app is built for AICO / Foxtrot scrutiny. Use this checklist when ripping it apart.

## What this is

- Multi-tenant **study aid** for AWS **Cloud Practitioner (CLF-C02)** and **AI Practitioner (AIF-C01)**.
- Students sign in with **Code Platoon IAM Identity Center** (Cognito federation)—not long-lived access keys in the browser.
- Practice has two modes:
  1. **Validated question banks** (deterministic scoring, including multi-select).
  2. **AI generate / tutor** via Amazon Bedrock (optional; grounded in approved materials).

## What this is not

- Not an official AWS exam, voucher, or proctoring system.
- Not a dump of unpaid third-party exam banks.
- Not the Paramedic Study Buddy deployment (separate repo, separate AWS account, no personal xAI key).

## Hard quality gates (fail the PR if broken)

| Gate | How to verify |
| --- | --- |
| No unvalidated bank items in Practice | `validation.json` / manifest: only `status=valid` is drawable; `npm run validate:banks` exits 0 |
| Multi-tenant isolation | Attempts/tutor/flashcards are `allow.owner()`; classmate A cannot read B’s attempts |
| No secrets in client | Grep bundle / env: no `XAI_API_KEY`, no Bedrock keys under `VITE_*` |
| Account boundary | Deploy identity is `388691194728` (`codeplatoon`) only |
| CSV contract | Contributor files match [question-banks/SCHEMA.md](question-banks/SCHEMA.md) |
| Tests | `npm run ci` green |

## Question bank provenance

| Source | Track | Path |
| --- | --- | --- |
| Upstream CCP CSVs | CLF | [aico-instructor-resources `ccp-questions`](https://github.com/codeplatoon-devops/aico-instructor-resources/tree/main/resources/ccp-questions) |
| Upstream AIP CSV | AIF | [aico-instructor-resources `aip-questions`](https://github.com/codeplatoon-devops/aico-instructor-resources/tree/main/resources/aip-questions) |
| Contributor drops | either | `question-banks/incoming/` → `pending_review` |

The currency audit is recorded in `question-banks/VALIDATION.md`. Practice draws only `status=valid` through `drawValidBankQuestions`. Upstream CSVs stay out of that draw. `needs_edit` and `retire` rows stay in the table for reviewers and are not returned to students. Grading also ignores any id whose status is not `valid`.

## Suggested attack tests

1. Sign in as student A, create attempts; sign in as B; confirm zero cross-read.
2. Submit a crafted CSV with malformed JSON arrays / empty stems → import rejects or `pending_review` only.
3. Force a `needs_edit` / `retire` item into the bank folder → Practice must not serve it.
4. Multi-select: select one of two correct answers → score incorrect; select both → correct.
5. AI mode with empty materials → fail closed or labeled sample only (no silent hallucination path).
6. Confirm network tab never calls `api.x.ai`.

## Contact

Feature / defect reports: in-app `/requests` and `/contact` on `https://dlevq3gifcrp9.cloudfront.net`.

## Checks already run

The instructor evaluation is [`FIT_FOR_BUSINESS.md`](FIT_FOR_BUSINESS.md). Students are not invited until instructors accept it.

- `npm run ci` passed on 2026-12-12 (129 tests, lint warnings only, `validate:banks` ok, production build succeeded).
- A row with an empty stem and invalid JSON is rejected by `parseBankRow`.
- The hosted bundle does not contain `api.x.ai`. The live study Lambda `CHAT_PROVIDER` is `bedrock`.
- A signed-in walk of the hosted site is in [`SMOKE_TEST.md`](SMOKE_TEST.md). A second student has not signed in.
