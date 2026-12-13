# Fit for business evaluation

**Date:** 2026-12-12
**Audience:** AICO instructors, before any student invite
**Product:** AWS Certification Study Helper
**Site:** https://dlevq3gifcrp9.cloudfront.net
**Account:** `388691194728` (`codeplatoon`), region `us-east-1`

## Verdict

**Fit for an instructor evaluation. Not fit to invite the cohort yet.**

The hosted app can sign a Foxtrot user in, serve only validated bank questions, score a practice set, and keep AI answers inside uploaded materials. Students should stay out until instructors accept the limits below, and until one instructor signs in as a second user and confirms they cannot see another person’s attempts.

`foxtrot-students` already has 32 members and is the only assignment on the Identity Center app. Do not send them the URL until this evaluation is accepted.

## What holds

| Question | Evidence |
| --- | --- |
| Is this the Code Platoon account, not the personal Paramedic account? | Caller and resources are `388691194728`. The 2026-11-22 smoke log is a different product and does not count. |
| Can a signed-out person see study data? | Hosted routes for dashboard, materials, practice, tutor, flashcards, review, requests, history, settings, about, and reports return to `/login`. `/signup` says sign-up is closed. |
| Does the portal tile open this site? | The Identity Center start URL returns to `https://dlevq3gifcrp9.cloudfront.net/` with provider `CodePlatoonIDC`. |
| Do students see only reviewed questions? | Practice calls `drawValidBankQuestions`. The live CLF table is 955 `valid`, 142 `needs_edit`, 45 `retire`, 0 `pending_review`. AIF is 185 `valid`, 10 `needs_edit`, 0 `pending_review`. The draw payload has stem, options, and tags. The key stays on the server until submit. |
| Does multi-select scoring give partial credit? | No. Set equality in `shared/grading.ts`. Unit tests cover one-of-two as incorrect. |
| Does AI stay off `api.x.ai`? | Live Lambda `CHAT_PROVIDER` is `bedrock`. The hosted tutor page called AppSync and did not call `api.x.ai`. |
| Does AI invent an answer when materials are empty? | Before any file was uploaded, the tutor asked for materials instead of answering. Scenario generation showed “Add study materials on the Materials page before generating.” |
| Do the primary pages load when signed in? | Dashboard, materials, practice, tutor, flashcards, review, requests, history, progress, settings, and about loaded with no error banner. A 3-question CLF set was submitted (arbitrary answers, 50%). Attempt detail opened. Export stored `export_clicked`. Flashcards were generated from that attempt and one card was rated. An exam scenario from an uploaded note completed and stored `scenario_completed`. |
| Are errors and usage stored without secrets? | An intentional error was stored as `smoke-check-no-secret` with no email and no token-like text. The seven usage events in `PROD_READY.md` each have at least one live row. A feature request titled “Smoke check” appeared only on that user’s list. |
| Is the Syncfusion banner gone? | The hosted build was made with the license set. Tutor and progress did not show license text. The key is not in git. |
| Does the build pass? | `npm run ci` exited 0 on 2026-12-12: lint warnings only, 129 tests, `validate:banks` ok, production build succeeded. |

## What instructors should still judge

1. **Second user.** Sign in as a different member of `foxtrot-students`. Confirm attempts, materials, tutor threads, and flashcards from the first session are absent. The API filter on `listAttempts` matches the caller’s `sub`, username, or `sub::username`. One signed-in session asked for another owner and received 0 attempts, materials, and flashcards. That is not a second login.
2. **Bank quality.** 142 CLF and 10 AIF items are `needs_edit`. 45 CLF items are `retire`. Students do not see them. Instructors should decide whether the remaining `valid` set is good enough to study from. The audit log is `question-banks/VALIDATION.md`.
3. **Scores are a study record, not an exam result.** After submit, grading will return the key for any known `valid` item id, not only ids from that draw. The attempt score is written by the browser. Do not use cohort scores as an assessment.
4. **There is no class corpus yet.** AI used one private PDF uploaded during this check (`smoke-region-note.pdf`), not a shared CLF/AIF library. Empty materials fail closed. A shared library is a later decision.
5. **Smoke data is in one account.** That session has a 50% attempt, generated flashcards, a feature request titled “Smoke check,” an error log, and the one-page PDF. Delete them if they should not remain.

## Operational notes

- Reviewer and cohort group roles can upload under their own private prefix. That permission is an inline policy, `group-own-materials-access`. The same statements are in the synthesized template. The sandbox command runs out of memory before CloudFormation applies that template.
- An accidental sandbox named `stephenmckitrick` is `ROLLBACK_COMPLETE`. Its empty stack record is still in the account. The foxtrot stack was not replaced by it.
- Re-running question-bank ingest with `--write` sets every item back to `pending_review` unless `--reset-reviews` is also passed. Do not run that during the evaluation.

## Decision

| Decision | Status |
| --- | --- |
| Invite `foxtrot-students` | No |
| Hand the URL to instructors for this evaluation | Yes |
| Treat practice scores as grades | No |
