# Production readiness

This file is the production-readiness checklist inherited from the Study Buddy fork. The logging, usage, feature-request, and Syncfusion gates below are in the Foxtrot app. Later work, including Jeopardy Mode, is outside this checklist.

Current pickup guide: [`HANDOFF.md`](./HANDOFF.md). Current phase status: [`PHASED_WORKFLOW.md`](./PHASED_WORKFLOW.md).

## Definition of Done — production readiness

1. Unhandled runtime errors are captured and stored (user-scoped or anonymized) with enough context to diagnose (route, message, stack or component, timestamp). No secrets or full API keys are logged.
2. Lightweight feature-usage events are recorded for key actions (practice test generated, tutor message sent, flashcard reviewed, scenario completed, review queue used, export clicked, feature request submitted). Events are user-scoped and queryable.
3. A Feature Request page exists (`/requests`), reachable from the app shell. Users can submit a title and description. Submissions are stored and visible to the owner.
4. Primary study surfaces have a recorded smoke pass in [`SMOKE_TEST.md`](./SMOKE_TEST.md). Jeopardy host checks passed on 2026-12-21. A `Student` join-and-submit pass is still open.
5. Syncfusion components (Grid, Chart, Chat UI) are registered correctly (`registerLicense` from `@syncfusion/ej2-base` at startup via `VITE_SYNCFUSION_LICENSE`). Local `dev` / `build` / `preview` and `deploy-web.sh` refuse an empty key so a trial banner cannot ship or hide in local smoke.
6. Build succeeds, lint is clean or warnings-only, no hardcoded secrets, and README notes the logging and request surfaces and any new env vars.
7. Existing study flows still work after a production-readiness change.

## Isolation choice

`ErrorLog`, `UsageEvent`, and `FeatureRequest` are **owner-isolated**. Feature requests show only the signed-in user’s submissions.

## Smoke test

Results: [`SMOKE_TEST.md`](./SMOKE_TEST.md). The 2026-11-22 PASS is the Paramedic app on account `570912405222` and is not evidence for this product.
