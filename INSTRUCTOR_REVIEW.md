# Instructor review guide

This app is built for AICO / Foxtrot scrutiny. Use this checklist when ripping it apart.

## What this is

- Multi-tenant **study aid** for AWS **Cloud Practitioner (CLF-C02)** and **AI Practitioner (AIF-C01)**.
- Students sign in with **Code Platoon IAM Identity Center** (Cognito federation)—not long-lived access keys in the browser.
- Practice has two modes:
  1. **Validated question banks** (deterministic scoring, including multi-select).
  2. **AI generate / tutor** via Amazon Bedrock (optional; grounded in approved materials).
- Staff with `bank-reviewers` can host **Jeopardy** from validated bank items. Students join at `/jeopardy`.

## What this is not

- Not an official AWS exam, voucher, or proctoring system.
- Not a dump of unpaid third-party exam banks.
- Not the Paramedic Study Buddy deployment (separate repo, separate AWS account, no personal xAI key).

## Hard quality gates (fail the PR if broken)

| Gate                                  | How to verify                                                                                   |
| ------------------------------------- | ----------------------------------------------------------------------------------------------- |
| No unvalidated bank items in Practice | `validation.json` / manifest: only `status=valid` is drawable; `npm run validate:banks` exits 0 |
| Multi-tenant isolation                | Attempts/tutor/flashcards are `allow.owner()`; classmate A cannot read B’s attempts             |
| No secrets in client                  | Grep bundle / env: no `XAI_API_KEY`, no Bedrock keys under `VITE_*`                             |
| Account boundary                      | Deploy identity is `388691194728` (`codeplatoon`) only                                          |
| CSV contract                          | Contributor files match [question-banks/SCHEMA.md](question-banks/SCHEMA.md)                    |
| Tests                                 | `npm run ci` green                                                                              |

## Question bank provenance

| Source            | Track  | Path                                                                                                                                           |
| ----------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Upstream CCP CSVs | CLF    | [aico-instructor-resources `ccp-questions`](https://github.com/codeplatoon-devops/aico-instructor-resources/tree/main/resources/ccp-questions) |
| Upstream AIP CSV  | AIF    | [aico-instructor-resources `aip-questions`](https://github.com/codeplatoon-devops/aico-instructor-resources/tree/main/resources/aip-questions) |
| Contributor drops | either | `question-banks/incoming/` → `pending_review`                                                                                                  |

The currency audit is recorded in `question-banks/VALIDATION.md`. Practice draws only `status=valid` through `drawValidBankQuestions`. Upstream CSVs stay out of that draw. `needs_edit` and `retire` rows stay in the table for reviewers and are not returned to students. Grading also ignores any id whose status is not `valid`. A practice draw returns a token. Grading returns keys and writes the score only for the ids in that token. `DRAW_TOKEN_SECRET` is set on the live bank Lambda and is not a client variable.

Validate bank is for Identity Center user types `Instructor` and `TA`. Both roles share the same certify actions. At sign-in the pre-token trigger adds Cognito group `bank-reviewers`. Students do not see that page.

## Fresh documentation for the next cohort

A new cohort does not re-validate the inherited CSV bank. Official pages cited on `valid` rows are fetched again, kept for 21 days, and used as the text a new question must quote. The full procedure is also in [docs/DOC_SNAPSHOTS.md](docs/DOC_SNAPSHOTS.md).

| Piece           | Where instructors look                                                                               | How long                                |
| --------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Page text       | `s3://amplify-awscertifications-studymaterialsbuckete077-5cfmkdpn79pe/doc-snapshots/<date>/<id>.txt` | 21 days from upload, then S3 deletes it |
| Source URL list | `question-banks/doc-sources.json`                                                                    | Stays in git                            |

The 21-day rule applies only to `doc-snapshots/`. Private student files and `class-library/` are not expired by it. The same rule is `expire-doc-snapshots-21-days` in `amplify/backend.ts`. The live bucket already has it.

Run this at the start of a cohort, from the repo root, after `aws sts get-caller-identity` shows account `388691194728`:

```bash
export AWS_PROFILE=codeplatoon
export AWS_REGION=us-east-1
npm run docs:refresh -- --dry-run
npm run docs:refresh
```

`--dry-run` still fetches pages and updates `doc-sources.json`. It does not upload. A real run writes plain text to S3. Commit `doc-sources.json` when a URL changes. Do not commit the page text.

Uploading the same object starts a new 21-day clock. If a cohort is still in session on day 21, run `npm run docs:refresh` again so those pages do not disappear mid-class.

A generated question is usable for that cohort only when its evidence sentence appears in the snapshot just fetched. A failed quote drops the item. That check replaces a TA pass over the old 500-row CSV bank. This job does not mark the old bank `valid` again.

### When a documentation URL moves or dies

The refresh follows HTTP redirects. If AWS serves the document at a new address, the script writes that address into `url` and appends the old one to `previousUrls`. The source `id` stays the same.

If the response is 404, or the connection fails, the source is marked `missing` and nothing is uploaded for it. The script does not guess a replacement. A wrong URL would ground new questions in the wrong document.

On 2026-12-13, `docs-aws-wellarchitected-framework-the-pillars-of-the-framework-html` returned HTTP 404 for `https://docs.aws.amazon.com/wellarchitected/latest/framework/the-pillars-of-the-framework.html`. That address is now in `previousUrls`. The live page is `https://docs.aws.amazon.com/wellarchitected/latest/framework/definitions.html`, which is the current framework definitions page and includes the six-pillar table. The 13 valid CLF rows that cite the pillars use that page as their source. Repair any later missing row as follows:

1. Read `title` and `lastError` on that entry in `question-banks/doc-sources.json`.
2. Search that title on the AWS docs site. Use an `https://docs.aws.amazon.com/` or `https://aws.amazon.com/` page. Do not point the entry at a blog, a mirror, or an unofficial question site.
3. Set `url` to the new page. Leave the dead address in `previousUrls`. Set `status` to `active` and clear `lastError`.
4. Run `npm run docs:refresh` again. Add `--retry-missing` if the row is still `missing` and you want the script to fetch it before you edit the file. After you set `status` to `active`, a normal refresh fetches it.
5. Commit `question-banks/doc-sources.json`.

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

The instructor evaluation is [`FIT_FOR_BUSINESS.md`](FIT_FOR_BUSINESS.md). Instructors accepted that evaluation on 2026-12-17. A later cohort still needs a fresh signed-in pass. Pickup steps are in [`HANDOFF.md`](HANDOFF.md).

- `npm run ci` covers lint, unit tests, `validate:banks`, and production build.
- A row with an empty stem and invalid JSON is rejected by `parseBankRow`.
- The hosted bundle does not contain `api.x.ai`. The live study Lambda `CHAT_PROVIDER` is `bedrock`.
- Hosted Syncfusion registration uses a version 35 Community license at build time. The key is not in git.
- A signed-in walk of the hosted site is in [`SMOKE_TEST.md`](SMOKE_TEST.md). The cross-read check is in [`FIT_FOR_BUSINESS.md`](FIT_FOR_BUSINESS.md).
