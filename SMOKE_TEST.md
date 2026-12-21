# Smoke test

Foxtrot smoke uses `AWS_PROFILE=codeplatoon` and account `388691194728` in `us-east-1`. Do not use `AWS_PROFILE=steve` or account `570912405222`.

Current cohort gate and isolation evidence: [`FIT_FOR_BUSINESS.md`](./FIT_FOR_BUSINESS.md). Next cohort pickup: [`HANDOFF.md`](./HANDOFF.md).

## Jeopardy, 2026-12-21

Foxtrot backend stack `amplify-awscertificationstudyhelper-foxtrot-sandbox-1b01be6813` reached `UPDATE_COMPLETE` at 10:25 AM MT. The hosted frontend at `https://dlevq3gifcrp9.cloudfront.net` was republished at 10:30 AM MT. Signed-in checks used the existing `steve` staff session after a hard refresh.

| Check | Result |
| --- | --- |
| Signed-out `/jeopardy` and `/jeopardy/host` redirect to `/login` | PASS. Both routes left the study app for `/login`. |
| Staff host creates a session and shows a join code | PASS. CLF-C02 lobby showed a 6-character join code. |
| Student joins, submits, and cannot change the answer after lock | Not run. This pass had no `Student` Identity Center session. `steve` and `testy` are staff. |
| Host lock, discuss vote counts, reveal, and score | PASS for the host path with 0 players. Cloud Concepts opened from the live valid bank, lock showed four choices at 0 votes, reveal showed the validated answer and official reference, and End game finished the session. Student scoring was not run. |
| `bank-reviewers` identity cannot join as a player | PASS. Join with the host code returned “Staff cannot join as players.” |

The existing Study dashboard still rendered after the publish. Rollback copies remain at git tags `v1.0.0` and `rollback/pre-docs-merge-2026-12-21`, and at `s3://aws-cert-study-foxtrot-web-388691194728-rollback-20261221/`.

## Hosted Syncfusion license, 2026-12-14

`scripts/deploy-web.sh` refuses a build without `VITE_SYNCFUSION_LICENSE`. The hosted site at `https://dlevq3gifcrp9.cloudfront.net` was republished with a version 35 Community license. The key is not in git. Refresh a signed-in session after that publish so the browser loads the new bundle.

## Hosted sign-in gate, 2026-12-12

Checked on `https://dlevq3gifcrp9.cloudfront.net` with no session.

| Path                                                                                                                                    | Result                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `/dashboard`, `/materials`, `/practice`, `/tutor`, `/flashcards`, `/review`, `/requests`, `/history`, `/settings`, `/about`, `/reports` | Redirect to `/login`. No study data on screen.                          |
| `/jeopardy`, `/jeopardy/host` | Rechecked 2026-12-21 after the Jeopardy publish. Both redirected to `/login`. |
| `/reports/preview/sample`                                                                                                               | Redirect to `/login`. The preview route is not in the production build. |
| `/signup`                                                                                                                               | Shows “Sign-up is closed” and does not create an account.               |

## Hosted signed-in pass, 2026-12-12

An existing session on `https://dlevq3gifcrp9.cloudfront.net` reached these pages with no error banner: dashboard, materials, practice, tutor, flashcards, review, requests, history, progress, settings, and about. The validated CLF-C02 and AIF-C01 banks both rendered choices before submit, and the answer key was not on the page. A later 3-question CLF set was submitted with arbitrary answers. History showed that attempt. Opening `/history/missing-smoke-id` showed a not-found state. Flashcards, materials upload, exam-scenario generation, feature requests, tutor fail-closed behavior, and `ErrorLog` capture were exercised in that pass. The smoke artifacts were deleted on 2026-12-13. Cross-account isolation was proven later with `testy` and is recorded in [`FIT_FOR_BUSINESS.md`](./FIT_FOR_BUSINESS.md).

## Foxtrot local check, 2026-12-12

Signed-in session on `http://localhost:5173` against the Vite app. This is not a full primary-surface pass.

| Surface                                                          | Result  | Notes                                                                                                                                  |
| ---------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard                                                        | PASS    | Signed-in dashboard rendered. Stats empty. A local session without `VITE_SYNCFUSION_LICENSE` can still show a Syncfusion trial banner. |
| Practice `?mode=scenario`                                        | PASS    | Question source is Generate from materials. Exam scenario is selected.                                                                 |
| Feature requests                                                 | PASS    | `/requests` shows title, description, and an empty owner list.                                                                         |
| Attempt detail, tutor, flashcards, materials, history, bank draw | Not run | No saved attempt in this session.                                                                                                      |

## Historical Paramedic log — not this product

The table below is a **Paramedic Study Buddy** sandbox run. It is not evidence for Foxtrot.

**Date:** 2026-11-22
**Environment:** Local Vite + Amplify sandbox on personal Paramedic account `570912405222`

| Surface                                             | Result | Notes                                                           |
| --------------------------------------------------- | ------ | --------------------------------------------------------------- |
| Auth through Progress, Feature requests, Syncfusion | PASS   | Separate product and account. Do not cite as Foxtrot readiness. |

## Blocking issues

None.

## Follow-ups (non-blocking)

- After any CloudFront publish, hard-refresh a signed-in browser so the old JS bundle is not cached.
- Use a `Student` Identity Center user type when checking student-only navigation. `Instructor` and `TA` see Validate bank.
