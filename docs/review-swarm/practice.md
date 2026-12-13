# PracticeAgent

Reviewed the current tree on 2026-12-13. Product code was not changed.

Docs used:

- Amplify Gen 2 custom operations: a query reads, a mutation modifies backend data; both declare arguments, a return type, and `.authorization()`. Invoke with the generated data client (`client.queries.*` / `client.mutations.*`). https://docs.amplify.aws/react/build-a-backend/data/custom-business-logic/
- Amplify Gen 2 auth: rules are deny-by-default. `allow.authenticated()` grants any signed-in user. `allow.owner()` stores the Cognito identity as `<sub>::<username>` and authorizes reads against that value. https://docs.amplify.aws/react/build-a-backend/data/customize-authz/ and https://docs.amplify.aws/react/build-a-backend/data/customize-authz/per-user-per-owner-data-access/
- React form submit: a `<form onSubmit>` receives the submit event. `event.preventDefault()` stops the browser from navigating. https://react.dev/reference/react-dom/components/form
- Repo contracts: `amplify/data/resource.ts` (`drawValidBankQuestions`, `gradeBankAttempt`, `BankItem`, `Attempt`), `INSTRUCTOR_REVIEW.md` attack tests 3–5, and the comments on `gradeStoredBankAnswer`, `signDrawToken`, and `isObjectiveCorrect`.

## Surface

| Flow | Entry | Scoring |
| --- | --- | --- |
| Bank draw | `PracticeTestPage.onGenerate` → `dataClient.queries.drawValidBankQuestions` | Lambda `drawValidBankQuestions` queries `status=valid`, strips the key, returns `signDrawToken` |
| Bank submit | Taking-form `onSubmit` → `onSubmitTest` → `attachBankKeys` → `dataClient.mutations.gradeBankAttempt` | `verifyDrawToken` then `gradeStoredBankAnswer` (set equality). Lambda `PutItem`s the Attempt |
| Generate | Same setup form, `questionSource === 'generate'` | Client `scoreAttempt` after `generatePracticeTest` + `verifyPracticeTest`. Client `Attempt.create` |
| Exam timer | `useEffect` 1s `setTimeout` while `examMode` | At 0, `onSubmitTest({ forcePartial: true })`. No server clock |
| Multi-select | Checkboxes store `JSON.stringify(texts)` | Bank: `gradeStoredBankAnswer`. History: `isMultiSelectCorrect` |
| Key display | Bank: key omitted until grade returns. Results: `isObjectiveCorrect(givenRaw, q)` | History/detail: `withCorrectedScore` / `isObjectiveCorrect` on the saved payload |

## Critical findings (severity, file:line, documented method, evidence)

### 1. Critical — bank submit throws before `gradeBankAttempt`

**Where:** `src/pages/PracticeTestPage.tsx:106-135` (uses `scope` and `track` at `125-126`). Those bindings exist only inside `PracticeTestPage` at `198-200`.

**Documented method:** `gradeBankAttempt` mutation (`amplify/data/resource.ts:216-227`). Arguments include required `answersJson` and `drawToken`, plus `scope`, `topicsJson`, and `questionsJson`. Amplify: a mutation is how the client modifies backend data, invoked as `client.mutations.<name>`.

**Evidence:** `attachBankKeys` is a module function. It builds the mutation input with `scope.trim()` and `track === 'aif'`. Neither name is a parameter, import, or module binding. Calling it from `onSubmitTest` (`668-672`) evaluates that object and throws `ReferenceError` before `dataClient.mutations.gradeBankAttempt`. The Lambda never verifies the draw token, never grades, and never writes the Attempt. `finishAttempt` (`418-435`) never runs, so the client does not `Attempt.create` either. The results view is unreachable for bank mode.

Vite/esbuild will still bundle this. TypeScript is what rejects `Cannot find name 'scope'`.

### 2. Critical — history rescore drops single-select bank keys when any multi-select item is gradable

**Where:**

- Writer omits `correctIndex`: `amplify/functions/bank-review/handler.ts:252-259`
- Grader ignores a one-element `correctIndexes` unless `type === 'multi_select'`: `shared/grading.ts:205-213`
- History replaces the stored score when any item is gradable: `src/lib/attempts.ts:111-140` via `scoreSavedQuestions` (`shared/grading.ts:302-329`)

**Documented method:** `gradeStoredBankAnswer` set equality (`shared/bankReview.ts:131-149`) is the submit score. `isObjectiveCorrect` (`shared/grading.ts:201-214`) is the history/detail score. `withCorrectedScore` is documented to re-score from raw questions and to keep `correctIndexes` (`src/lib/attempts.ts:104-110`, `shared/grading.ts:298-301`).

**Evidence:** The Lambda score (`handler.ts:202-204`) is text set-equality and is correct. The row it writes has `correctIndexes` and no `correctIndex` / `correctAnswer`. `isObjectiveCorrect` enters `isMultiSelectCorrect` only when `type === 'multi_select'` or `correctIndexes.length > 1`. A single-select bank row (`type: 'multiple_choice'`, `correctIndexes: [n]`) returns `null` (ungradable) and `scoreAttempt` drops it from the denominator (`shared/grading.ts:267-271`).

`withCorrectedScore` keeps the server score only when `objectiveTotal + writtenGraded === 0` (`src/lib/attempts.ts:125`). A pure single-select bank attempt stays at the server percent. A mixed attempt does not. Four correct singles plus one wrong multi-select is 80% on the server. History counts only the multi-select: 0/1 → 0%. The same mix with the multi-select correct becomes 1/1 → 100%. That is the hosted “history showed 100%” failure, still present for the payload `saveBankAttempt` actually writes.

`shared/grading.test.ts:192-226` (“a mixed bank attempt keeps multi-select in the score”) supplies `correctIndex` on every single. The server writer does not. The test does not cover this payload.

Same-session results are a different path. `attachBankKeys` (`168-181`) does set `correctIndex` for non-multi questions, and the results badge calls `isObjectiveCorrect(givenRaw, q)` (`src/pages/PracticeTestPage.tsx:1276-1290`). `givenRaw` is the stored answer. The `'; '`-joined string is only the label `given` (`1277-1279`). That results-page bug is fixed in this file. It never runs today because finding 1 throws first. After finding 1 is fixed, in-session results can be right while history still diverges.

`AttemptDetailPage.tsx:210-230` and `src/lib/exportAttempt.ts:60-79` grade the normalized question. `normalizeAttemptQuestions` keeps `correctIndexes` (`src/lib/attempts.ts:75-78`) and still has no `correctIndex` on a server row, so every single-select bank item renders “answer key unavailable (not scored)” while a mixed attempt’s header shows the rescored percent.

### 3. High — empty student materials do not fail closed when the shared course index returns text

**Where:** `src/pages/PracticeTestPage.tsx:500-514` and `773-778`; `src/lib/ragContext.ts:59-96`; `src/lib/materialContext.ts:108-115`; `amplify/functions/xai-study/handler.ts:26-30` and `519-535`.

**Documented method:** `INSTRUCTOR_REVIEW.md:85` attack 5: AI mode with empty materials must fail closed or be labeled sample only. `generatePracticeTest` requires `context` (`amplify/data/resource.ts:262-273`). `requireString` rejects a blank string (`handler.ts:26-30`).

**Evidence:** Lexical fallback with zero ready files returns `context: ''` and `usedSample: false` (`materialContext.ts:108-115`). The page then throws “does not fill in sample notes” (`PracticeTestPage.tsx:511-514`) and never calls `generatePracticeTest`. Blank context is also rejected on the Lambda. There is no sample-notes string left in retrieval: every `usedSample` assignment in `ragContext.ts` and `materialContext.ts` is `false`.

The page still calls `retrieveCourseContext` first (`ragContext.ts:60-82`). That reads the shared S3 `rag-index`, not the student’s Material rows (`xai-study/handler.ts:519-535`). A hit returns `usedSample: false` and generation continues. The setup alert says generation “stays inside those files” (`PracticeTestPage.tsx:777-778`) even when `readyCount === 0`, and the Generate button stays enabled (`997-999` disables only while `contextLoading`). Attack 5 is met for sample notes and for a totally empty context. It is not met for “no student files”: the shared index is an unlabeled third path.

The sample badge (`1023-1024`) and `usedSampleContext` on client `Attempt.create` (`427`) are wired. Nothing in the current retrieval sets `usedSample` true, so the badge cannot appear.

### 4. Medium — generate exam mode ships the answer key in the mutation response

**Where:** `src/pages/PracticeTestPage.tsx:521-592` and `1084-1089`. Bank strip is `96-104` and `shared/bankReview.ts:102-115`.

**Documented method:** Bank contract: `drawValidBankQuestions` returns `status=valid` items without the key (`amplify/data/resource.ts:165-168`, `202-210`). Exam-mode copy on the page: correctness stays hidden until submit (`1087-1088`). Generate scoring is client `scoreAttempt` (`679-684`), which needs `correctIndex` in memory.

**Evidence:** Bank draw uses `toStudentBankQuestion` (no key, no explanation) and `withoutAnswerKey`. Generate stores the model questions, including `correctIndex`, and also sends `correctIndex` to `verifyPracticeTest` (`550-559`). Hiding the badge does not hide the network body. This matches a study aid that grades generate mode in the browser. It does not match the exam-mode sentence for that source.

### 5. Medium — server bank Attempt drops exam metadata and trusts client question text

**Where:** `amplify/functions/bank-review/handler.ts:244-287`; client skip at `src/pages/PracticeTestPage.tsx:418-435` and `667-678`.

**Documented method:** `Attempt` is `allow.owner()` (`amplify/data/resource.ts:20-35`). Amplify owner value is `<sub>::<username>`. `attemptOwner` (`shared/bankReview.ts:237-247`) writes that shape. `gradeBankAttempt` is the mutation that modifies data, so the Lambda write is the right place for the score.

**Evidence:** `saveBankAttempt` returns an id only when `ATTEMPT_TABLE_NAME` is set and `scope` is non-empty (`230-231`). `alreadySaved` then skips `Attempt.create`. The Lambda row hardcodes `mode: 'practice'`, `retrieval: 'bank'`, `grades: []`, `usedSampleContext: false` (`279-286`). Exam mode, the timer, and elapsed seconds from `finishAttempt` (`397-416`) are discarded. Stems and options stored for history are the client `questionsJson` (`244-260`), not a fresh read of `BankItem`. The numeric score is from the table. The history rescore in finding 2 then trusts those client options plus `correctIndexes`.

Owner format itself matches the Amplify `<sub>::<username>` contract, and `verifyDrawToken` binds the token to that same owner (`handler.ts:170-177`, `shared/bankReview.ts:227`).

## Passing checks

### Bank draw — unvalidated items are not served

**Contract:** `INSTRUCTOR_REVIEW.md:38` and attack 3 (`84`). `drawValidBankQuestions` is an authenticated query (`amplify/data/resource.ts:202-210`). `BankItem` model access is `allow.group('bank-reviewers')` only (`170-190`), so students have no model CRUD. Amplify: `allow.authenticated()` is any signed-in user; model rules are deny-by-default.

**Code:** `queryByStatus` key condition is `cert = :cert AND #status = :status` with `:status` set to `'valid'` (`handler.ts:120-134`, called at `308`). `toStored` drops rows whose status is not a bank status (`96-103`). `toStudentBankQuestion` returns id, type, stem, options, tags (`shared/bankReview.ts:102-114`). The page strips any key that still arrived (`PracticeTestPage.tsx:96-104`, `464`). Cert must be `clf` or `aif` (`302-305`). Count is clamped to 1–15 (`307`). Empty valid set: the page throws and stays on setup (`465-468`). A `needs_edit` / `retire` id is not in this query.

### Draw token gates grade

**Contract:** `INSTRUCTOR_REVIEW.md:38`. `signDrawToken` / `verifyDrawToken` (`shared/bankReview.ts:182-235`): HMAC-SHA256, owner, 4-hour `DRAW_TTL_MS`, non-empty id list. Secret is Lambda env, not `VITE_*` (`amplify/backend.ts:126-130`, `handler.ts:56-59`).

**Code:** `drawValidBankQuestions` signs the picked ids for `requireOwner` (`handler.ts:306-316`). `gradeBankAttempt` calls `verifyDrawToken` before any key is loaded (`170-177`) and throws `ticket.reason` on failure. Answers whose id is absent from the token, duplicated, or past the first 15 rows are ignored (`188-195`). Each id is `GetItem`’d and skipped unless `status === 'valid'` (`153-163`, `197-200`). A `needs_edit` id cannot be graded by stuffing it into `answersJson`. Tests: `shared/bankReview.test.ts:43-86` (key omitted, partial multi-select incorrect, token owner and expiry).

`gradeBankAttempt` is `allow.authenticated()`, so any signed-in user may invoke it. The token owner check is what stops cross-student grading. That matches the review note. It is not a second auth rule on the schema.

Missing `DRAW_TOKEN_SECRET` throws “Practice draws are not configured” on both draw and grade (`56-59`). Fail closed.

### Bank submit — set equality, server score write

**Contract:** `gradeStoredBankAnswer` “Order does not matter” (`shared/bankReview.ts:131-149`). `isMultiSelectCorrect` “set of selected option indexes equals the key set” (`shared/grading.ts:61-85`). Attack 4 (`INSTRUCTOR_REVIEW.md:85`): one of two correct answers is incorrect; both are correct.

**Code:** Expected and picked texts are normalized into sets. Correct iff both sets are non-empty and the same size and every pick is in the key (`146-149`). One of two fails the size check. Both pass. Order does not matter. Empty string is incorrect (`140-142`, test at `bankReview.test.ts:60-61`). Grading uses the stored options’ texts, so the shuffle in `presentBankItem` (`72-92`) does not move the key. The page stores multi-select as `JSON.stringify` of option texts (`PracticeTestPage.tsx:1127-1131`). `parseMultiSelectAnswer` accepts that JSON array (`shared/grading.ts:39-58`).

After a successful grade, `saveBankAttempt` writes `scorePercent`, `mcCorrect`, and `mcTotal` (`handler.ts:266-277`). `attemptTable.grantWriteData` is on the bank-review Lambda (`amplify/backend.ts:124-125`). The client treats a returned `attemptId` as already saved (`PracticeTestPage.tsx:183-188`, `678`, `418`). This is the right split once finding 1 is fixed: one owner-scoped row, score computed on the server.

### Results page — raw JSON, not the display string

**Contract:** `isObjectiveCorrect` must see the raw answer. `correctOptionText` joins multi-select keys with `'; '` for display only (`shared/grading.ts:216-225`).

**Code:** `givenRaw = (answers[q.id] ?? '').trim()` is passed to `isObjectiveCorrect` (`PracticeTestPage.tsx:1276-1290`). `parseMultiSelectAnswer(givenRaw).join('; ')` is assigned to `given` and rendered as “Your answer”. A correct pair and a wrong single answer will badge from the JSON array. This check passes. It is blocked in bank mode by finding 1.

### Generate form submit

**Contract:** React `<form onSubmit>` plus `preventDefault`.

**Code:** Setup form submit calls `onGenerate`, which starts with `event.preventDefault()` (`444-445`, button `type="submit"` at `997-998`). Taking form submit calls `preventDefault` then `onSubmitTest()` (`1015-1019`). Native navigation does not replace the SPA. Generate count is clamped 3–15 (`517`). Objective items that fail `verifyPracticeTest` are removed (`544-583`). Fewer than `min(3, requested)` verified questions throws and does not enter the taking phase (`579-582`). The Lambda also refuses a batch under that floor (`xai-study/handler.ts:298-304`).

### Exam timer (study timer)

**Contract:** `INSTRUCTOR_REVIEW.md:15-16` says this is not a proctored exam.

**Code:** Timer state runs only while `phase === 'taking' && examMode && timeLimitMinutes && secondsLeft` (`309-324`). At 0 it calls `onSubmitTest({ forcePartial: true })` once. Unanswered bank items are scored wrong (scenario packs are the only path that blocks empty answers, `639-650`). The clock is the browser. That matches the study-aid contract. Bank auto-submit still hits finding 1.

### Sample-context labeling (dead, not a silent sample path)

**Contract:** Attack 5 allows a labeled sample path. The page badge is `Using sample context` when `usedSample` is true (`1023-1024`).

**Code:** Current retrieval never sets `usedSample: true`. Empty lexical context fail-closes (finding 3). There is no unlabeled sample-notes generator on this page.

## Suggested fixes (minimal diff preferred)

1. **Unbreak bank submit.** Pass `scope` and `track` into `attachBankKeys` (or move the function inside the component). The mutation call at `117-135` should read those arguments. No other behavior change. Add a typecheck of this file to CI if `npm run ci` does not already run `tsc`.

2. **Make history use the key the Lambda stores.** In `isObjectiveCorrect`, when `correctIndex` and `correctAnswer` are absent and `correctIndexes` has length 1, grade that index the same way `expectedIndex` grades `correctIndex`. One line of policy in `shared/grading.ts:205-213`, plus a `scoreSavedQuestions` case shaped like `saveBankAttempt` (options, `correctIndexes`, no `correctIndex`) mixed with a multi-select. That one change fixes the history percent, the detail “key unavailable” line, and export together. Optionally also set `correctIndex: indexes[0]` in `saveBankAttempt` when `correctAnswers.length === 1` so old readers agree.

3. **Empty materials.** If attack 5 means “no personal files”, skip `retrieveCourseContext` when `readyCount === 0` and keep the existing throw at `511-514`. If the shared course index is intentional, change the alert at `777-778` so it says the shared course index is used when the student has no files. Do not label that path “sample”.

4. **Exam bank rows.** Pass `mode` into `gradeBankAttempt` and store it in `payloadJson` instead of the hardcoded `'practice'` at `handler.ts:285`. Leave client `Attempt.create` skipped when `attemptId` is set.

5. **Generate exam keys.** Leave client-side `scoreAttempt` as it is, or move generate grading behind a mutation the way bank mode already does. A UI hide is not a key hide while `generatePracticeTest` returns `correctIndex`.
