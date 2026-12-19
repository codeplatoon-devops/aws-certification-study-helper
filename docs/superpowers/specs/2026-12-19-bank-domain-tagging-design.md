# Bank domain tagging and instructor domain report

Date: 2026-12-19
Status: Implemented. Ready for review. Do not deploy until asked.

## Problem

Instructors and TAs need to see which exam domain each student is missing so they can review those items if a tag looks wrong.

The live cohort report does not do that today. It infers a domain from the attempt `scope` string. Practice opens on the default label `CLF-C02 Domain 1: Cloud Concepts`, and the bank draw is a random sample that is not filtered by domain. As a result, mixed drills are filed under Cloud Concepts. Full exams use the scope `CLF-C02 full practice exam`, which the domain parser does not recognize, so those attempts add no domain.

On 2026-12-19 the live bank had 1,277 valid items (1,092 CLF, 185 AIF). None had `domainNumber`. All 480 questions on the 22 official student attempts had `domainNumber: null`.

## Goal

Tag each valid bank question with the CLF-C02 or AIF-C01 domain it belongs to, then make the instructor report score weakness from those question domains.

Success looks like this:

- A valid bank item either has a reviewed-range `domainNumber` or stays untagged.
- The instructor weakest-domain column and domain chart use per-question accuracy from tagged items.
- Old official attempts pick up domains by looking up current bank tags. Student attempt history is not rewritten.
- Untagged questions still count toward the overall score and stay out of every domain rate.
- Question text, options, and keys stay off the cohort report payload.

## Decisions already approved

1. Auto-tag with Bedrock, using existing tags only as hints, then write `domainNumber` immediately.
2. If the classifier is unsure, invalid, or fails, leave `domainNumber` empty. The question stays drawable.
3. This pass tags the bank, saves domain lookup for the report, and fixes instructor domain reporting. It does not filter Practice draws.
4. Historical attempts look up the tagged bank at report time.
5. The cohort Lambda gets read-only IAM access to `BankItem`.

## Domain list

Use the public exam-guide domains already defined in `shared/domains.ts`.

CLF-C02:

1. Cloud Concepts
2. Security and Compliance
3. Cloud Technology and Services
4. Billing, Pricing, and Support

AIF-C01:

1. Fundamentals of AI and ML
2. Fundamentals of GenAI
3. Applications of Foundation Models
4. Guidelines for Responsible AI
5. Security, Compliance, and Governance for AI Solutions

A stored `domainNumber` is valid only when `findDomain(cert, domainNumber)` succeeds.

## Architecture

Three pieces, kept separate:

1. **Classifier.** Pure functions that build the prompt, parse the model JSON, and decide whether a result may be written.
2. **Tagging job.** A local staff script. It reads valid `BankItem` rows, calls Bedrock, and writes only `domainNumber`.
3. **Cohort report.** The existing staff Lambda. It reads attempt payloads and bank domain tags, then scores domains per question.

Students never call the tagging job. The cohort report never returns stems, options, or keys.

```text
valid BankItem
    -> tagging job / Bedrock
    -> BankItem.domainNumber or leave empty

official Attempt.payloadJson question ids + correct/incorrect
    -> cohort Lambda lookup BankItem.id
    -> per-question domain accuracy
    -> weakestDomain and domainAverages
```

## Classifier contract

One Bedrock call per question. The user prompt includes:

- cert (`clf` or `aif`)
- stem
- options
- tags
- first explanation, if present
- the allowed domain list for that cert

Existing tags are hints. The model must not treat a missing tag as proof of a domain.

The model returns JSON only:

```json
{"domainNumber": 1, "confidence": "high", "reason": "short"}
```

Write rules:

- Write `domainNumber` only when `confidence` is exactly `high` and `findDomain(cert, domainNumber)` succeeds.
- `medium`, `low`, a missing field, an out-of-range number, bad JSON, timeout, throttle, or any other failure leaves the row untagged.
- Do not write the reason onto the bank row.

Model:

- Env var `DOMAIN_TAG_MODEL`.
- Default `amazon.nova-pro-v1:0`, because a wrong domain would mislead instructor review.
- The job fails closed if the model id is empty.
- Calls use Bedrock through IAM. No client-side model keys. The tutor chat model is unchanged.

## Tagging job

Script: `scripts/tag-bank-domains.ts`
npm script: `npm run tag:domains`

Runtime rules:

- Confirm caller account is `388691194728` with profile `codeplatoon`, region `us-east-1`, before any write.
- Read `BankItem` rows with `status = valid` only. Do not tag `pending_review`, `needs_edit`, or `retire`.
- Skip a row that already has a valid `domainNumber` for its cert, so a stopped run can resume.
- Update only `domainNumber` and `updatedAt`. Do not change status, stem, options, keys, tags, notes, or currency fields.
- `--dry-run` classifies and prints counts without writing.
- Default is a live write after the account check.
- Log counts only: scanned, skipped already tagged, written, left empty, failed. Do not log stems, options, or student data.

The job uses the operator's local AWS credentials. It does not add a new always-on Lambda.

After a live run, produce a spot-check list for instructor review:

- 20 CLF items spread across domains 1-4
- 10 AIF items spread across domains 1-5
- every valid item left untagged

The list may include item id, cert, domain number or `untagged`, and a short stem excerpt for staff review. It is not committed to git.

## Instructor report scoring

`projectAttemptRow` keeps the saved `payloadJson` on the in-memory attempt fact so the report can read question ids and results. The public report object still omits question text.

For each official attempt:

1. Read saved questions from `payloadJson`.
2. For each question id, look up the current `BankItem`.
3. Count the question toward a domain only when the bank row exists, the cert matches the attempt track, and `domainNumber` is valid.
4. Correctness comes from the saved attempt result for that question.
5. Ignore attempt `scope` and `topicsJson` for domain math.

Domain accuracy is tagged correct questions divided by tagged questions in that domain. It is not the whole-attempt percent copied onto every domain found on the scope.

Weakest domain is the tagged domain with the lowest accuracy. Ties break by more tagged questions, then by domain label. If a student has no tagged questions, `weakestDomain` is null and the table shows `n/a`.

The cohort domain chart uses the same per-question rates across all students.

New graded attempts may still copy `domainNumber` onto the saved payload when the bank has it. The report trusts the live bank lookup, so older attempts pick up tags without rewriting history.

If a question id is missing from the bank, treat that question as untagged.

The cohort Lambda currently scans attempts and profiles. This pass adds a bank read that projects `id`, `cert`, and `domainNumber` only.

## IAM

The cohort Lambda already reads `Attempt` and `StudentProfile`. This pass adds:

- environment variable `BANK_ITEM_TABLE_NAME`
- `bankTable.grantReadData(backend.cohortProgress.resources.lambda)`

That grant is read-only: `GetItem`, `BatchGetItem`, `Query`, `Scan`, and the other read actions Amplify includes in `grantReadData`. The cohort role must not receive bank write, update, or delete.

Students still cannot read `BankItem` through AppSync. Bank review stays `allow.group('bank-reviewers')`.

This is an IAM expansion. The policy lands in `amplify/backend.ts` with the code. Applying it to the live Foxtrot sandbox waits for an explicit deploy request after spec approval, implementation, and review.

When the handler code exists, generate the Lambda policy with IAM Policy Autopilot from the cohort handler source, then keep the Amplify `grantReadData` grant as the bank-table read path.

## Error handling

- Tagging job account mismatch: exit before any write.
- Bedrock or parse failure on one item: leave that item untagged, count it, continue.
- Report bank lookup failure: fail the cohort report with the existing temporary-unavailable error. Do not fall back to scope-based domains.
- Missing bank row or invalid domain: treat the question as untagged.

## Testing

Add unit tests before the matching implementation.

Classifier and job:

- high confidence plus a valid domain writes that number
- medium or low confidence writes nothing
- out-of-range domain writes nothing
- bad JSON writes nothing
- already tagged rows are skipped
- dry-run does not write

Report:

- a mixed-domain attempt scores each tagged question in its own domain
- untagged questions affect overall score only
- a full exam with tagged questions produces domain averages
- an old payload with null `domainNumber` still scores from the bank lookup
- a default Domain 1 scope with mixed question domains does not mark every question as Cloud Concepts
- the public report object still omits stems, options, and keys
- `studentReportKeys` stays the public field list

IAM and wiring:

- `backend.ts` grants the cohort Lambda read access to `BankItem`
- the cohort handler reads `BANK_ITEM_TABLE_NAME`
- no bank write grant is added to the cohort role

Run `npm run ci` before any deploy request.

## Out of scope

- Filtering Practice or flashcard draws by domain
- Adding a domain editor on Validate bank
- Tagging `pending_review`, `needs_edit`, or `retire` items
- Changing student-facing Practice copy, except where a later pass filters draws
- Rewriting saved attempt payloads
- Deploying the sandbox, hosting, or IAM until explicitly requested after review

## Deploy gate

Do not deploy from this spec alone.

Order after approval:

1. Implement against this spec.
2. Run `npm run ci`.
3. Review the code, including the cohort Lambda bank-read grant.
4. Deploy only when asked. Confirm account `388691194728` first. After deploy, read back stack status, Lambda env, IAM, and tags `Project=aws-cert-study` and `Cohort=foxtrot`.
5. Run the tagging job, then the spot-check list.
6. Confirm the live instructor report no longer files mixed drills under Cloud Concepts from the default scope.

## Review questions

Please confirm or correct these before implementation:

1. Default tagging model `amazon.nova-pro-v1:0` is acceptable for 1,277 valid items.
2. Only `confidence: "high"` may write a domain.
3. The tagging job may write live `domainNumber` values after the account check, with `--dry-run` available.
4. Practice domain filtering and the Validate bank domain editor stay in a later pass.
5. Deploy stays blocked until you ask for it after reviewing the implemented change.
