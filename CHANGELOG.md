# Changelog

Tags on `codeplatoon-devops/aws-certification-study-helper` are the cohort releases.

## v1.1.0 — 2026-12-21

Tag `v1.1.0` is the cohort handoff and Jeopardy release. A tag is not a live deploy. On 2026-12-21 the Foxtrot backend and hosted frontend were published after the tag. Host create, lock, reveal, and staff join refusal passed. A `Student` join-and-submit pass is still open.

After that tag, git lists the five Jeopardy alarms on `/reports` and records the live Jeopardy publish in the handoff docs. The hosted staff panel still shows 12 alarms until that catalog is published.

- Jeopardy Mode: staff host a classroom game from validated bank items. Students join with a code. Answers lock before discussion. Scoring, tiebreakers, and missed review stay on the server.
- Domain scores on the cohort report, from tagged bank questions.
- CloudWatch dashboard, SNS alarm email, 30-day Lambda logs, and tutor X-Ray.
- Cohort handoff guide for the next AICO class: [HANDOFF.md](HANDOFF.md).
- Documentation refresh: alarm counts, tutor model, smoke-test Jeopardy checklist, and production-readiness notes match current git.

## v1.0.0 — 2026-12-17

Tag `v1.0.0` points at `78bda3f` (`Merge pull request #12`).

This is the first tagged Foxtrot release: Identity Center sign-in, validated CLF and AIF bank practice, owner-isolated study data, Bedrock tutor, and the CloudFront site.
