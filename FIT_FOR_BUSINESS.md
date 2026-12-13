# Fit for business evaluation

**Date:** 2026-12-12
**Audience:** AICO instructors, before any student invite
**Product:** AWS Certification Study Helper
**Site:** https://dlevq3gifcrp9.cloudfront.net
**Account:** `388691194728` (`codeplatoon`), region `us-east-1`

## Verdict

**Fit for an instructor evaluation. Not fit to invite the cohort yet.**

The hosted app can sign a Foxtrot user in, serve only validated bank questions, score a practice set, and keep AI answers inside uploaded materials. A second student signed in on 2026-12-13. That session did not show the first student’s attempts, materials, tutor threads, flashcards, or feature requests. Students should stay out until instructors accept the limits below.

`foxtrot-students` already has 32 members and is the only assignment on the Identity Center app. Do not send them the URL until this evaluation is accepted.

## What holds

| Question                                                              | Evidence                                                                                                                                                                                                                                                                                        |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Is this the Code Platoon account, not the personal Paramedic account? | Caller and resources are `388691194728`. The 2026-11-22 smoke log is a different product and does not count.                                                                                                                                                                                    |
| Can a signed-out person see study data?                               | Hosted routes for dashboard, materials, practice, tutor, flashcards, review, requests, history, settings, about, and reports return to `/login`. `/signup` says sign-up is closed.                                                                                                              |
| Does the portal tile open this site?                                  | The Identity Center start URL returns to `https://dlevq3gifcrp9.cloudfront.net/` with provider `CodePlatoonIDC`.                                                                                                                                                                                |
| Do students see only reviewed questions?                              | Practice calls `drawValidBankQuestions`. The live CLF table is 955 `valid`, 142 `needs_edit`, 45 `retire`, 0 `pending_review`. AIF is 185 `valid`, 10 `needs_edit`, 0 `pending_review`. The draw payload has stem, options, and tags. The key stays on the server until submit.                 |
| Does multi-select scoring give partial credit?                        | No. Set equality in `shared/grading.ts`. Unit tests cover one-of-two as incorrect.                                                                                                                                                                                                              |
| Does AI stay off `api.x.ai`?                                          | Live Lambda `CHAT_PROVIDER` is `bedrock`. The hosted tutor page called AppSync and did not call `api.x.ai`.                                                                                                                                                                                     |
| Does AI invent an answer when materials are empty?                    | Before any file was uploaded, the tutor asked for materials instead of answering. Scenario generation showed “Add study materials on the Materials page before generating.”                                                                                                                     |
| Do the primary pages load when signed in?                             | Dashboard, materials, practice, tutor, flashcards, review, requests, history, progress, settings, and about loaded with no error banner on 2026-12-12. The smoke attempt, flashcards, and “Smoke check” request from that pass were deleted on 2026-12-13. `testy` later saved one AIF attempt. |
| Are errors and usage stored without secrets?                          | Usage events remain on the `steve` account. The intentional `smoke-check-no-secret` row was deleted on 2026-12-13. Twelve earlier app-exception rows remain and do not contain tokens.                                                                                                          |
| Is the Syncfusion banner gone?                                        | The hosted build was made with the license set. Tutor and progress did not show license text. The key is not in git.                                                                                                                                                                            |
| Does the build pass?                                                  | On 2026-12-13, 144 tests and `validate:banks` passed. Lint was warnings only. The production build failed on `attachBankKeys` using `scope` and `track` outside the component, then succeeded after those values were passed in. The frontend was synced to CloudFront the same day. |

## What instructors should still judge

1. **Second user. Done 2026-12-13.** Identity Center user `testy` is in `foxtrot-students`. Cognito created `codeplatoonidc_testy` at 09:17. The display name is Stephen McKitrick, the same person-name as `steve`, and the usernames are different accounts. Signed in as `codeplatoonidc_testy`: dashboard shows 0 tests and no attempts; Materials says no materials yet (`smoke-region-note.pdf` is absent); History says no attempts yet; opening the first user’s attempt URL returns `Not Authorized to access getAttempt` and does not show the questions; Tutor says no threads yet; Flashcards says 0 cards and no attempts; Requests says no requests yet (`Smoke check` is absent). Validate bank is not in this user’s navigation.
2. **Bank quality.** 142 CLF and 10 AIF items are `needs_edit`. 45 CLF items are `retire`. Students do not see them. Instructors should decide whether the remaining `valid` set is good enough to study from. The audit log is `question-banks/VALIDATION.md`.
3. **Scores are a study record, not an exam result. Proven 2026-12-13.** `codeplatoonidc_testy` saved attempt `3247b7c5-b43a-4af3-a15c-a6f1c95098b7` at 09:24 (AIF-C01 Domain 1, 5 questions). The stored fields are score 80, objective 4/5. An independent read of those five bank keys agrees: the sentencing multi-select is wrong; monitoring, AWS Config, the risk register, and the HIPAA pair are right. The browser wrote that 80. History on the hosted site then showed 100% and 3/3 because rescore drops `correctIndexes`. The results page labeled the HIPAA pair Incorrect because it graded the display string instead of the saved JSON. Both display bugs were fixed and the frontend was synced to CloudFront on 2026-12-13. A new signed-in results check of that label has not been repeated. The same `testy` session then called `gradeBankAttempt` with three ids that were not in that draw: valid `aif:aip.csv:1` returned its two keyed answers (“Implement regular bias audits…” and “Establish human review processes…”); `needs_edit` `aif:aip.csv:46` and retired `clf:chunked_ccp_questions_05.csv:43` returned nothing. Submit used to reveal the key for any known `valid` id. The local bank function now requires a draw token bound to that student and those question ids, ignores every other id, and writes the Attempt score itself. The frontend that sends the draw token was synced to CloudFront on 2026-12-13. The foxtrot sandbox stack is the live API. A sandbox update is still required before that token check is what the hosted grade call runs. `DRAW_TOKEN_SECRET` must be set for that deploy and must not be a `VITE_` variable. Do not use cohort scores as an assessment.
4. **There is no class corpus yet. Checked 2026-12-13 as `codeplatoonidc_testy`.** Materials says “No shared class materials yet” and “No materials yet.” The smoke PDF has been removed from the first account. Empty materials fail closed. A shared library is a later decision.
5. **Smoke data on the `steve` account. Deleted 2026-12-13.** Removed both practice attempts, 8 flashcards, the feature request titled “Smoke check,” the error log `smoke-check-no-secret`, both Region tutor threads, the material row, and the S3 object `smoke-region-note.pdf` (917 bytes). `testy` attempt `3247b7c5-b43a-4af3-a15c-a6f1c95098b7` is still there at 80%. The `steve` profile, usage events, and the other 12 error logs (app exceptions, not the smoke marker) were left in place.

## Operational notes

- Reviewer and cohort group roles can upload under their own private prefix. That permission is an inline policy, `group-own-materials-access`. The same statements are in the synthesized template. On 2026-12-13, `npx ampx sandbox --once --identifier foxtrot` passed synthesis and type checks, published assets, then aborted with a JavaScript heap out-of-memory error at 8 GB, 12 GB, and 16 GB. The foxtrot stack stayed `UPDATE_COMPLETE`. CloudFormation did not apply that run.
- Checked 2026-12-13. `amplify-awscertificationstudyhelper-stephenmckitrick-sandbox-92ac7c246c` does not exist. The live API is `amplify-awscertificationstudyhelper-foxtrot-sandbox-1b01be6813`, status `UPDATE_COMPLETE` at 00:46 UTC. CloudFront is the static site only. `scripts/deploy-web.sh` does not change this stack.
- Re-running question-bank ingest with `--write` sets every item back to `pending_review` unless `--reset-reviews` is also passed. Do not run that during the evaluation.
- Official documentation snapshots and moved-URL repair are in [`docs/DOC_SNAPSHOTS.md`](./docs/DOC_SNAPSHOTS.md). Page text under `doc-snapshots/` expires after 21 days. The URL list stays in `question-banks/doc-sources.json`.

## Decision

| Decision                                        | Status |
| ----------------------------------------------- | ------ |
| Invite `foxtrot-students`                       | No     |
| Hand the URL to instructors for this evaluation | Yes    |
| Treat practice scores as grades                 | No     |
