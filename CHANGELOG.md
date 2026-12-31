# Changelog

Tags on `codeplatoon-devops/aws-certification-study-helper` are the cohort releases.

## v1.2.0 — 2026-12-30

Tag `v1.2.0` adds weekly quizzes, Jeopardy tournaments, and fixes for exam review numbering and question quality. Rollback point for the backend is `rollback/pre-v1.2.0-2026-12-30`.

### Exam review and question quality

- Review keeps the question numbers students saw on the exam, shows the permanent label, and adds a "Show incorrect only" filter. Older bank attempts say their original order was not saved.
- A full exam serves only questions with a current currency check, preferring already-checked questions in each domain. If 65 are not available, the exam does not start. Drills can still include unchecked questions.
- A question the currency check rejects is quarantined for staff. Its status stays `valid`, and Practice and Jeopardy skip it until staff mark it valid.
- Students can report a question from their own attempt. Validate bank has a paged Flagged filter and shows miss rates.
- AI practice audits answer keys on the server and drops questions the audit cannot confirm. Source links are limited to official AWS hosts.
- `npm run quality:banks` writes a local structural and citation report for staff.
- Upsert ingest keeps staff repairs and review data for unchanged questions and leaves retired questions alone.

### Weekly quizzes

- Staff generate 12-question weekly quizzes from AICO curriculum, review drafts, and release them. Students take one scored attempt, and instructors see results on Cohort reports.
- Drafts carry a verbatim lesson quote, pass a blind answer check, and are balanced across the week. Staff can regenerate a single draft.

### Bank, Jeopardy, and study

- Permanent question numbers such as `CLF-0042`, 65 more AIF Domain 1–3 questions, and AIF explanations for every valid question.
- Jeopardy tournaments, a single-screen host board, manual timer start, sound, and timer logging. Staff who are not hosting can play.
- Practice shows official AWS exam weights and scoring.
- The tutor searches an index of the class corpus.
- Builds refuse to run without a Syncfusion license, and sign-out no longer reopens the previous page.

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
