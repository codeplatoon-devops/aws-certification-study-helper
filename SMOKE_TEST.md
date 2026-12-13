# Smoke test

Foxtrot smoke uses `AWS_PROFILE=codeplatoon` and account `388691194728` in `us-east-1`. Do not use `AWS_PROFILE=steve` or account `570912405222`.

## Foxtrot local check, 2026-12-12

Signed-in session on `http://localhost:5173` against the current Vite app. This is not a full primary-surface pass and not a sandbox deploy of the bank-grading mutation.

| Surface                                                          | Result  | Notes                                                                                                                                                                                                 |
| ---------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard                                                        | PASS    | Signed-in dashboard rendered. Stats empty (0 attempts). No Syncfusion “Legend module” console warning. License banner warning remains because `VITE_SYNCFUSION_LICENSE` is unset in this environment. |
| Practice `?mode=scenario`                                        | PASS    | Question source is Generate from materials, Exam scenario is selected, button reads Generate verified pack.                                                                                           |
| Feature requests                                                 | PASS    | `/requests` shows title, description, and an empty owner list.                                                                                                                                        |
| Attempt detail, tutor, flashcards, materials, history, bank draw | Not run | No saved attempt in this session. Bank draw still depends on the next sandbox deploy before answer keys leave the live API.                                                                           |

## Hosted signed-in pass, 2026-12-12

An existing session on `https://dlevq3gifcrp9.cloudfront.net` reached these pages with no error banner: dashboard, materials, practice, tutor, flashcards, review, requests, history, progress, settings, and about. The validated CLF-C02 and AIF-C01 banks both rendered choices before submit, and the answer key was not on the page. A later 3-question CLF set was submitted with arbitrary answers. History shows that attempt at 50% with 3 questions, and the attempt detail page opened. Opening `/history/missing-smoke-id` showed a not-found state and did not crash. Copying the latest attempt started a download, and `export_clicked` was stored. Flashcards generated from that attempt were saved, one card was rated Good, and `flashcard_reviewed` was stored. A cited one-page PDF, `smoke-region-note.pdf`, was uploaded to the signed-in user’s private materials and its text was extracted. Exam-scenario generation then produced a pack, the written steps were submitted, and `scenario_completed` was stored. The feature-request form stored a request titled “Smoke check,” and that title appeared in the owner’s list. A tutor reply stayed inside uploaded materials: there were none, so it asked for files. The page called AppSync and did not call `api.x.ai`. An intentional browser error was stored in `ErrorLog` with the message `smoke-check-no-secret`. That row had no email address and no token-like text. From the signed-in session, `listAttempts` returned 2 rows and 1 owner. Asking for attempts, materials, or flashcards owned by `not-a-real-owner` returned 0 rows. A second student has not signed in, so the other direction is not proven. The hosted build was republished with `VITE_SYNCFUSION_LICENSE` set at build time. The key is not in git. After that publish, the tutor page and the progress page did not show Syncfusion license text.

## Hosted sign-in gate, 2026-12-12

Checked on `https://dlevq3gifcrp9.cloudfront.net` with no session. This is not a signed-in pass.

| Path | Result |
| --- | --- |
| `/dashboard`, `/materials`, `/practice`, `/tutor`, `/flashcards`, `/review`, `/requests`, `/history`, `/settings`, `/about`, `/reports` | Redirect to `/login`. No study data on screen. |
| `/reports/preview/sample` | Redirect to `/login`. The preview route is not in the production build. |
| `/signup` | Shows “Sign-up is closed” and does not create an account. |

## Historical Paramedic log — not this product

The table below is a **Paramedic Study Buddy** sandbox run. It is not evidence for Foxtrot.

**Date:** 2026-11-22
**Environment:** Local Vite `http://127.0.0.1:5173` + Amplify sandbox (personal Paramedic account; not Code Platoon)
**Build:** `npm run lint` (warnings only) + `npm run build` OK
**Note:** CloudFront was not redeployed in this pass; smoke used local SPA against live sandbox AppSync.

| Surface                | Result | Notes                                                                                                                |
| ---------------------- | ------ | -------------------------------------------------------------------------------------------------------------------- |
| Auth (login)           | PASS   | Cognito email/password → `/dashboard`                                                                                |
| Dashboard              | PASS   | Stats, CTAs, Requests nav; no Syncfusion license banner                                                              |
| Materials              | PASS   | Upload UI + private-storage copy; empty/list OK                                                                      |
| Practice test          | PASS   | Context loaded (materials + RAG chunks); generate reached **taking** phase                                           |
| Exam mode UI           | PASS   | Checkbox + timer field present on setup (not full timed run)                                                         |
| Scenario mode UI       | PASS   | Radio + pack size; scope must name a chapter; verified badge on taking                                               |
| Scenario verified pack | PASS   | Chapter 12 count=1 verified; pack default 1; sequential multi-pack; mid-pack submit guard; full evidence-quote match |
| Study Now (schedule)   | PASS   | Cycle 17 JSON ClassMaterial + Dashboard card deployed; Nov 27 focus → cardiology / Thanksgiving week                 |
| History                | PASS   | Empty state OK (no submitted attempt in this session)                                                                |
| Attempt detail         | SKIP   | No saved attempt id this session; code path unchanged from v1.2                                                      |
| Tutor                  | PASS   | Page + threads panel load                                                                                            |
| Flashcards             | PASS   | Generate/review UI loads                                                                                             |
| Review today           | PASS   | Due cards / empty + quiz CTA                                                                                         |
| Progress               | PASS   | Chapter/topic map loads                                                                                              |
| Feature requests       | PASS   | Submit + list: “Smoke test request” persisted (owner-isolated)                                                       |
| Syncfusion Grid/Chart  | PASS   | `registerLicense` at startup; no license banner on Dashboard; History empty (no grid rows)                           |
| Error/usage models     | PASS   | Schema deployed (`ErrorLog`, `UsageEvent`, `FeatureRequest`); track wired on success paths                           |

## Blocking issues

None.

## Follow-ups (non-blocking)

- Redeploy web (`npm run deploy:web`) when ready so CloudFront picks up `/requests` + telemetry.
- Complete a full verified scenario pack submit + attempt-detail export (badge + vignettes).
