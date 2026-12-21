# Fit for business evaluation

**Date:** 2026-12-14
**Audience:** AICO instructors, before any student invite
**Product:** AWS Certification Study Helper
**Site:** https://dlevq3gifcrp9.cloudfront.net
**Account:** `388691194728` (`codeplatoon`), region `us-east-1`

## Verdict

**Fit to invite the cohort.** Instructors accepted this evaluation and the limits below on 2026-12-17. Follow [Rollout](#rollout-2026-12-19).

The hosted app can sign a Foxtrot user in, serve only validated bank questions, score a practice set, and keep AI answers inside uploaded materials. A second account signed in on 2026-12-13 and did not see the first user’s attempts, materials, tutor threads, flashcards, or feature requests.

`foxtrot-students` has 42 members (31 `Student`, 7 `TA`, 4 `Instructor`) and is the only assignment on the Identity Center app. Assignment is required, so nobody outside that group can open the tile.

## What holds

| Question                                                              | Evidence                                                                                                                                                                                                                                                |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Is this the Code Platoon account, not the personal Paramedic account? | Caller and resources are `388691194728`.                                                                                                                                                                                                                |
| Can a signed-out person see study data?                               | Hosted study routes return to `/login`. `/signup` says sign-up is closed.                                                                                                                                                                               |
| Does the portal tile open this site?                                  | The Identity Center start URL returns to `https://dlevq3gifcrp9.cloudfront.net/` with provider `CodePlatoonIDC`.                                                                                                                                        |
| Do students see only reviewed questions?                              | Practice calls `drawValidBankQuestions`. Live CLF is 957 `valid`, 136 `needs_edit`, 49 `retire`. AIF is 185 `valid`, 10 `needs_edit`. The draw payload has stem, options, and tags. The key stays on the server until submit.                           |
| Does multi-select scoring give partial credit?                        | No. Set equality in `shared/grading.ts`.                                                                                                                                                                                                                |
| Does AI stay off `api.x.ai`?                                          | Live Lambda `CHAT_PROVIDER` is `bedrock`. The hosted tutor page calls AppSync only.                                                                                                                                                                     |
| Does AI invent an answer when materials are empty?                    | Empty materials fail closed. Tutor asks for files. Scenario generation tells the student to add materials first.                                                                                                                                        |
| Do the primary pages load when signed in?                             | Dashboard, materials, practice, tutor, flashcards, review, requests, history, progress, settings, and about loaded with no error banner.                                                                                                                |
| Are scores protected after a draw?                                    | `gradeBankAttempt` requires a draw token bound to that student and those question ids. `DRAW_TOKEN_SECRET` is an Amplify `secret()` on the bank Lambda (not a `VITE_` variable).                                                                        |
| Who sees Validate bank?                                               | Identity Center user type `Instructor` or `TA` should receive Cognito group `bank-reviewers` at sign-in via the pre-token trigger. `Student` must not get the group. Nav and `/bank-review` are gated client-side; AppSync/IAM still require the group. |
| Is the Syncfusion banner gone?                                        | Hosted build of 2026-12-14 includes a version 35 Community license at build time. The key is not in git. Refresh the signed-in page after that publish.                                                                                                 |
| Does the build pass?                                                  | `npm run ci` covers lint, unit tests, `validate:banks`, and production build.                                                                                                                                                                           |

## What instructors should still judge

1. **Bank quality.** 136 CLF and 10 AIF items are `needs_edit`. 49 CLF items are `retire`. Students do not see them. Decide whether the remaining `valid` set is good enough to study from. The audit log is `question-banks/VALIDATION.md`.
2. **Scores are a study record, not an exam result.** Practice scores are for study. Do not use them as grades. Owner GraphQL writes on `Attempt` are still a residual risk until locked down.
3. **Class-materials RAG is live as of 2026-12-21.** The tutor Lambda can retrieve a frozen corpus: official AWS snapshot text, `officialKnowledge.json` facts, and pinned Week 05/06 AICO lesson markdown. Personal uploads can still be empty. Empty personal materials no longer mean the tutor has no class context. A signed-in browser smoke of that path is still open. Answer keys stay out of RAG.
4. **Staff sign-in.** Set Identity Center user type to `Instructor` or `TA` when adding staff to `foxtrot-students`. They must sign in again after a type change before Validate bank appears.

## Go-live limits still open (2026-12-17)

Students should treat verified-bank drills and full exams as the only scored practice. AI practice and AI flashcards stay available and are labeled as not from the verified bank. Readiness ignores those scores.

1. **Six-month revalidation is not a draw filter.** `drawValidBankQuestions` still returns every item with `status = valid`. It does not drop an item only because staff last marked it valid more than six months ago. Staff must re-validate stale items until that filter ships. That is the next backend change on the draw path. The automated docs check is separate: with `CURRENCY_VALIDATE=1`, a draw serves items with a currency pass in the last 180 days first, then Bedrock-checks up to a budget (drill: draw size; full exam: 10 + 5). A model rejection does not demote by default: on 2026-12-17 the Nova Micro check rejected two correct keys (Dedicated Hosts for BYOL licensing; Storage Gateway plus Direct Connect), so rejections are logged as `currency_rejected` for staff review and the item stays `valid`. Set `CURRENCY_DEMOTE=1` to demote on an explicit rejection. Timeouts and unparseable replies never demote. Remaining slots are filled with `valid` items not yet re-checked, and Practice shows that count. The pool warms as students draw.
2. **Weak-topic drills are not domain-filtered.** The drill draw is a random sample of valid items. The API accepts `cert`, `count`, and `form` only. Study, Review, and Practice say so. Do not describe those links as a domain-scoped exam. A filter is blocked on data, not code: as of 2026-12-17 none of the 1,277 valid items (1,092 CLF, 185 AIF) carries a domain in `domainNumber`, a `domain` column, tags, or notes, so a server-side filter would return zero rows. Tag the bank by domain first, then add `domainNumber` to `drawValidBankQuestions`.
3. **The tutor runs on Amazon Nova Pro, not Grok.** On 2026-12-17 Grok 4.7 on Bedrock took 19-40 seconds per reply (one word: about 21 seconds), and the tutor must answer within about 26 seconds, so every tutor message timed out. Nova Pro answers in 1-2 seconds. The change is `TUTOR_CHAT_MODEL` in `amplify/functions/xai-study/resource.ts`. Set it back to the Grok profile when Grok latency allows. On 2026-12-21 `rag-index/manifest.json` was published (708 chunks, 100% coverage). Live `retrieveCourseContext` returned semantic hits for CLF and AIF queries. A signed-in browser tutor pass is still open.
## Staff vs student login proof (2026-12-17)

| Check                          | Result                                                                                                                                                                                       |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bank-reviewers` on 2026-12-19 | `edison`, `errick`, `kim`, `jonathan`, `troy`, `steve`, `jamie`. `julius`, `robby`, and `ying` get it on first sign-in. `testy` is `TA` and gets it on its next sign-in.                     |
| `cohort-reports` on 2026-12-19 | `troy` only. The pre-token trigger deployed 2026-12-18 adds it for `Instructor` and `TA`; other staff get it on their next sign-in.                                                          |
| Validate bank + class publish  | Instructor/TA (`bank-reviewers`) only; students redirected from `/bank-review`                                                                                                               |
| Currency Bedrock on draw       | Enabled (`CURRENCY_VALIDATE=1`) with Nova Micro. Lazy on draw; 180-day TTL. Live backlog 2026-12-17: 1,277 valid items need a first pass (~$0.20–0.50 one-time if all are eventually drawn). |

## Isolation check (2026-12-13)

Identity Center user `testy` and Cognito user `codeplatoonidc_testy` are a separate account from `steve`. That session showed no attempts of its own, no materials, no tutor threads, no flashcards, and no feature requests from the first account. Opening the first user’s attempt URL returned `Not Authorized to access getAttempt`.

On that day Validate bank was absent. `testy` later has user type `TA`, so a new sign-in receives the staff screens. Use a `Student` account when checking the student-only navigation.

## Operational notes

- The live cohort API is `amplify-awscertificationstudyhelper-foxtrot-sandbox-1b01be6813`. On 2026-12-21 that stack reached `UPDATE_COMPLETE` from `v1.1.0`, and the hosted frontend was republished. Host Jeopardy create, lock, reveal, and staff join refusal passed. A `Student` join-and-submit pass is still open. CloudFront is the static site only. `scripts/deploy-web.sh` publishes the frontend and requires `VITE_SYNCFUSION_LICENSE` (or `~/.cursor/secrets/syncfusion-license-35` on this machine). Next cohort pickup: [`HANDOFF.md`](./HANDOFF.md).
- Update the API with `npx ampx sandbox --once --identifier foxtrot` after `aws sts get-caller-identity` shows `388691194728`. The identifier must stay `foxtrot`.
- Observability: 17 alarms, dashboard `aws-cert-study-foxtrot`, and SNS topic `aws-cert-study-foxtrot-alarms` live in the `observability` nested stack after the 2026-12-21 Jeopardy backend publish. Lambda logs keep 30 days. The tutor Lambda has X-Ray tracing, so each Bedrock call is its own trace segment. Deploys require `ALARM_EMAILS`. Git lists those 17 alarms on `/reports`. The hosted staff panel still shows the original 12 until the cohort-progress Lambda and frontend are republished with that catalog.
- Re-running question-bank ingest with `--write` sets every item back to `pending_review` unless `--reset-reviews` is also passed. Do not run that during the evaluation.
- Official documentation snapshots are in [`docs/DOC_SNAPSHOTS.md`](./docs/DOC_SNAPSHOTS.md). Page text under `doc-snapshots/` expires after 21 days.

## Decision

| Decision                                        | Status                               |
| ----------------------------------------------- | ------------------------------------ |
| Invite `foxtrot-students`                       | Yes (instructor sign-off 2026-12-17) |
| Hand the URL to instructors for this evaluation | Done                                 |
| Treat practice scores as grades                 | No                                   |

## Rollout (2026-12-19)

Access is already in place: the Identity Center app requires assignment and `foxtrot-students` is its only assignment. Going live is an announcement, not an access change.

**Readiness read on 2026-12-19:** stack `UPDATE_COMPLETE`; tutor errors on 2026-12-17 (missing course index, Grok timeouts) stopped after the Nova Pro and index-missing fixes, and post-fix calls returned in 0.2-1.2 s; Nova Pro quota is 250 requests/min on demand; budget `aws-cert-study-foxtrot` is $0.74 of $100 with email alerts at 80% and 100%. Alarms went live later on 2026-12-19 (see Observability in `README.md`).

1. **Go/no-go (about 15 min, before the announcement).**
   - Sign in fresh as a `Student` account: run a short drill and confirm the score saves on Progress. Confirm the first-login walkthrough plays and closes, and that Validate bank and Cohort reports are absent.
   - Sign in fresh as a `TA`: confirm Validate bank and Cohort reports appear.
   - Watch `public/walkthrough.mp4` once end to end.
   - 2026-12-19: skipped by decision; staff spot-check after the announcement instead. The last Student-account smoke ran on the build before `78bda3f`, so the walkthrough, Settings nav, and Progress copy have not been seen from a Student account.
2. **Announce.** Draft saved in `#aico-foxtrot-ew_classroom` on 2026-12-19. Send the portal tile link and the student note below in the class channel. Students open the app from the Identity Center portal, not by typing the CloudFront URL into a new account.
3. **First hour.** Watch the `aws-cert-study-foxtrot` CloudWatch dashboard. The `aws-cert-study-foxtrot-*` alarms email the `aws-cert-study-foxtrot-alarms` topic, including `staff-group-on-student` if a `Student` signs in holding a staff group. That live set includes the five Jeopardy alarms. Answer sign-in questions in the class thread.
4. **Day 1 to 3.** Check daily: errors, spend against the $100 budget, `currency_rejected` items for staff review, and student feedback requests.
5. **Pause if needed.** Remove the `foxtrot-students` assignment from the Identity Center app (reversible; data is kept), or roll the frontend back by redeploying the previous commit with `scripts/deploy-web.sh`.

**Student note (draft).** This is a study aid, not official AWS exam content, and practice scores are not grades. Scored practice comes from the instructor-verified question bank; AI practice and AI flashcards are labeled and do not count toward Exam readiness. Weak-topic drills draw from the whole track because the bank is not yet tagged by domain. The tutor answers from your uploaded files, official AWS documentation, and the frozen class corpus. Chat does not hold answer keys.
