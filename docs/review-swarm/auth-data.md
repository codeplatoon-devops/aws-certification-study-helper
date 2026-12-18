# AuthDataAgent

Static review of authorization only. No product code was changed. No second Cognito user was signed in, so the classmate attack is a rule walk, not a live cross-account read. `INSTRUCTOR_REVIEW.md` line 100 already records that a second student has not signed in.

Docs loaded: [Customize your auth rules](https://docs.amplify.aws/react/build-a-backend/data/customize-authz/), [Per-user / owner](https://docs.amplify.aws/react/build-a-backend/data/customize-authz/per-user-per-owner-data-access/), [Signed-in user](https://docs.amplify.aws/react/build-a-backend/data/customize-authz/signed-in-user-data-access/), [User groups](https://docs.amplify.aws/react/build-a-backend/data/customize-authz/user-group-based-data-access/), [Public API key](https://docs.amplify.aws/react/build-a-backend/data/customize-authz/public-data-access/).

## Surface

### Documented contract

Amplify Gen 2 authorization is deny-by-default. Multiple rules on one model are logically OR. Field-level rules replace the model rule for that field. Dynamic rules (`allow.owner()`, `allow.ownerDefinedIn()`, `allow.groupsDefinedIn()`) are not supported on custom queries and mutations; an Amplify backend deploy fails if they are used there. Static rules (`allow.publicApiKey()`, `allow.authenticated()`, `allow.group()`, `allow.groups()`) are supported on those operations.

| Method | Contract |
| --- | --- |
| `allow.owner()` | Adds an `owner` string and fills it with the creating user. Default stored value is `<sub>::<username>`. The API authorizes the full value, or `sub`, or `username`. Default operations are create, read, update, and delete of **that owner's** records. **By default, an owner can reassign `owner` on an existing record to another user.** The documented lock is a field rule: `owner: a.string().authorization(allow => [allow.owner().to(['read', 'delete'])])`. |
| `allow.authenticated()` | Any signed-in user (user pool JWT, or identity pool / OIDC if that provider is selected). This is not per-record. `.to(['read'])` limits operations. |
| `allow.group('name')` | Full access for members of that Cognito user-pool group unless `.to([...])` narrows it. Group names come from `defineAuth({ groups })`. |
| `allow.publicApiKey()` | Anyone who has the AppSync API key. Not per-user. |

`defineData` here sets `defaultAuthorizationMode: 'userPool'` (`amplify/data/resource.ts` 369-373). There is no schema-level `allow.publicApiKey()`, no `allow.guest()`, and no `apiKeyAuthorizationMode`.

### Auth resource and account boundary

`amplify/auth/resource.ts` 12-17 defines email login and groups `bank-reviewers` and `cohort-reports`. It does not declare SAML, an account id, or a hosted UI domain. The file comment (lines 7-10) says Identity Center is wired in `amplify/backend.ts` because `defineAuth` has no SAML provider in this setup.

Account boundary is the SAML metadata URL in `amplify/backend.ts` 57-59:

`https://portal.sso.us-east-1.amazonaws.com/saml/metadata/Mzg4NjkxMTk0NzI4X2lucy03MjIzYTkxOGRjOTMzYzlh`

The prefix `Mzg4NjkxMTk0NzI4` is base64 for `388691194728` (Code Platoon). Related auth hardening in the same file: unauthenticated identities off (`backend.ts` 44-47), hosted UI providers limited to `CodePlatoonIDC` (`backend.ts` 90), and `AdminCreateUserConfig.AllowAdminCreateUserOnly` true (`backend.ts` 98-102), which blocks the public SignUp API. Federated first login can still create a user (comment on line 98).

`defineAuth` still has `loginWith.email: true` (`auth/resource.ts` 13-15). The client still calls `signUp` (`src/auth/AuthProvider.tsx` 100-107) from public routes `/signup` and `/confirm` (`src/App.tsx` 71-72). That is a local-account path for admin-created users. It is not a second AWS account. A deploy of this backend to another account would still point the IdP metadata at the Code Platoon Identity Center instance.

### Route guards

| Path | Guard | Evidence |
| --- | --- | --- |
| `/login`, `/signup`, `/confirm` | Public | `src/App.tsx` 70-72 |
| `/` | OAuth return, then `/dashboard` | `src/App.tsx` 30-56, 101 |
| `*` | Redirect to `/dashboard` | `src/App.tsx` 102 |
| `/reports` | `RequireAuth` then `RequireCohortReporter` | `src/App.tsx` 74-78, `src/auth/RequireCohortReporter.tsx` 5-31 |
| `/reports/preview/:mode` | **No `RequireAuth`.** Compiled only when `import.meta.env.DEV` | `src/App.tsx` 65-69 |
| App pages including `/bank-review`, `/history`, `/tutor` | `RequireAuth` only | `src/App.tsx` 74-98 |
| `RequireAuth` | Redirects to `/login` when `isAuthenticated` is false | `src/auth/RequireAuth.tsx` 4-20 |

`/bank-review` is not wrapped in a group route. `BankReviewPage` checks `currentUserIsBankReviewer()` in the browser (`src/pages/BankReviewPage.tsx` 52-53, 102-112) and otherwise renders an alert. That check is not the authorization boundary. `RequireCohortReporter` is the same kind of client check (`src/lib/bankAccess.ts` 15-20) in front of a group-gated query.

The dev preview route builds an in-memory report (`src/components/layout/ReportsShell.tsx` 49-100). It does not call `cohortProgressReport`. Production builds drop the route (`App.tsx` 65).

### Every model

Implicit `owner` is not declared on any model, and no model applies the documented field-level lock.

| Model | Rule | Lines |
| --- | --- | --- |
| `Material` | `allow.owner()` | `amplify/data/resource.ts` 7-18 |
| `Attempt` | `allow.owner()` | 20-35 |
| `TutorThread` | `allow.owner()` | 37-44 |
| `Flashcard` | `allow.owner()` | 46-59 |
| `CourseChunk` | `allow.owner()` | 62-73 |
| `ClassMaterial` | `allow.owner()` OR `allow.authenticated().to(['read'])` | 79-93 |
| `ClassChunk` | `allow.owner()` OR `allow.authenticated().to(['read'])` | 95-110 |
| `ErrorLog` | `allow.owner()` | 113-122 |
| `UsageEvent` | `allow.owner()` | 124-132 |
| `FeatureRequest` | `allow.owner()` | 134-142 |
| `StudentProfile` | `allow.owner()` | 148-163 |
| `BankItem` | `allow.group('bank-reviewers')` only | 170-190 |
| `StudyCheckIn` | `allow.owner()` | 251-260 |

`BankItem` also defines `listBankItemsByCert` (`resource.ts` 187-189). That query is a model operation, so it uses the same group rule. Students do not get a model read of `pending_review`, `needs_edit`, or `retire`.

`ClassMaterial` and `ClassChunk` match the shared-library comment: any signed-in user can read every row, including `extractedText` and `embeddingJson`. Owners alone can create, update, and delete. OR semantics make that read cover every owner, not only the caller. Private models do not add `allow.authenticated()`.

### Every custom operation

`allow.owner()` is not used on these operations, which matches the non-model rule. Isolation for them is the Lambda, not an AppSync owner filter.

| Operation | AppSync rule | Lines | What the handler actually enforces |
| --- | --- | --- | --- |
| `cohortProgressReport` | `allow.group('cohort-reports')` | `resource.ts` 196-200 | `isCohortReporter` (`cohort-progress/handler.ts` 70-72). Then a scan of **every** attempt and profile, projected to owner, score, scope, topics, completedAt, preferredName (`handler.ts` 74-84). `payloadJson` is not in the projection. |
| `drawValidBankQuestions` | `allow.authenticated()` | `resource.ts` 202-210 | Queries `status = valid` only (`bank-review/handler.ts` 308). Strips the key via `toStudentBankQuestion` (`shared/bankReview.ts` 102-114). Signs a token bound to `attemptOwner` (`handler.ts` 306-315). |
| `gradeBankAttempt` | `allow.authenticated()` | `resource.ts` 216-227 | See the flag below. |
| `listBankReviewQueue` | `allow.group('bank-reviewers')` | `resource.ts` 229-238 | `requireReviewer` (`handler.ts` 319-322, 329). Returns stored items, including `correctIndexes`, for the requested status. |
| `setBankItemStatus` | `allow.group('bank-reviewers')` | `resource.ts` 240-249 | `requireReviewer` (`handler.ts` 346). Rejects `pending_review` (`handler.ts` 349-350). |
| `generatePracticeTest` | `allow.authenticated()` | `resource.ts` 262-273 | `xai-study/handler.ts` 766-767. No per-user data read. Arguments are the caller's payload. |
| `gradeWrittenAnswers` | `allow.authenticated()` | `resource.ts` 275-283 | `handler.ts` 769-770. Same. |
| `tutorChat` | `allow.authenticated()` | `resource.ts` 285-298 | `handler.ts` 772-773. `studentContext` is a client string (`resource.ts` 291-292), not a server read of `StudentProfile`. |
| `generateFlashcards` | `allow.authenticated()` | `resource.ts` 300-309 | `handler.ts` 774-776. |
| `generateClinicalScenario` | `allow.authenticated()` | `resource.ts` 316-328 | `handler.ts` 778-779. Handler throws and does not generate (`handler.ts` 756-759). |
| `verifyPracticeTest` | `allow.authenticated()` | `resource.ts` 335-343 | `handler.ts` 781-782. |
| `retrieveCourseContext` | `allow.authenticated()` | `resource.ts` 345-354 | `handler.ts` 784-786. Reads the shared `rag-index/` prefix granted to the function (`backend.ts` 140), not another student's `Material` row. |
| `embedQuery` | `allow.authenticated()` | `resource.ts` 356-363 | `handler.ts` 787-788. |

`xai-study/handler.ts` 762-789 does not read `event.identity`. AppSync still requires a user-pool JWT before the function runs, because each mutation is `allow.authenticated()`.

### Attack cases (auth / data)

**Classmate A cannot read B's attempts, tutor threads, or flashcards.**

`Attempt` (line 35), `TutorThread` (line 44), and `Flashcard` (line 59) are `allow.owner()` only. Under the owner contract, list/get/update/delete are authorized against A's `<sub>::<username>` (or A's `sub`, or A's `username`), not against every row. The same pattern covers `Material`, `CourseChunk`, `ErrorLog`, `UsageEvent`, `FeatureRequest`, `StudentProfile`, and `StudyCheckIn`.

A student who is not in `cohort-reports` cannot call `cohortProgressReport` (`resource.ts` 199 plus `handler.ts` 70-72). A student who is not in `bank-reviewers` cannot call `BankItem` or the review mutations.

This does **not** stop a `cohort-reports` member from seeing every student's score, scope, topic JSON, and preferred name. That is the staff query, and it omits question text. It also does **not** stop a signed-in classmate from reading `ClassMaterial` and `ClassChunk`.

`gradeBankAttempt` writes the attempt with `owner` set to `attemptOwner(identity)` (`handler.ts` 170, 272; `shared/bankReview.ts` 237-246), which is the same `<sub>::<username>` shape Amplify stores. B's token fails A's grade call because `claims.owner !== owner` (`shared/bankReview.ts` 227).

**`needs_edit` / `retire` are not served by the draw.**

Two layers:

1. **Auth rule.** Students have no `BankItem` access. Only `bank-reviewers` can read the table, including non-valid rows (`resource.ts` 190). `listBankReviewQueue` is the same group (`resource.ts` 237) and repeats the check (`handler.ts` 329).
2. **Lambda filter.** `drawValidBankQuestions` calls `queryByStatus(cert, 'valid', 2000)` (`handler.ts` 308). The student payload drops `correctIndexes` and explanations (`shared/bankReview.ts` 102-114). `getValidItem` returns null unless `stored.status === 'valid'` (`handler.ts` 153-163). `gradeBankAttempt` skips that id (`handler.ts` 197-199). A `needs_edit` or `retire` id in `answersJson` or `questionsJson` is ignored unless it is also in the signed token, and the token is built only from the valid sample (`handler.ts` 191, 310-312).

**`gradeBankAttempt` flag.**

Yes. The mutation is `allow.authenticated()` (`resource.ts` 226). Any signed-in student may invoke it.

Yes. The schema requires `drawToken: a.string().required()` (`resource.ts` 220). GraphQL rejects a missing or null argument. It does **not** check the HMAC, the owner, the expiry, or the id list.

The token check is only in the Lambda: `gradeBankAttempt` calls `verifyDrawToken` at `amplify/functions/bank-review/handler.ts` 171-177, using `DRAW_TOKEN_SECRET` from the function environment (`handler.ts` 56-59, set in `backend.ts` 126-130). `.env.example` 35-37 says that variable is not a `VITE_` variable. Verification rules are `shared/bankReview.ts` 207-234 (signature, owner, four-hour expiry, non-empty ids). Answer text is returned only for ids that pass `getValidItem` (`handler.ts` 197-200).

That split matches the documented limit: custom mutations cannot use `allow.owner()`. If the Lambda check were removed, AppSync would still allow every signed-in user to call the mutation.

### Secrets and client bundle

`src/` does not reference `XAI_API_KEY`, `api.x.ai`, Bedrock credentials, or `DRAW_TOKEN_SECRET`. Client `VITE_` uses found: Cognito ids and IdP name (`AuthProvider.tsx` 134), `VITE_SYNCFUSION_LICENSE` (`src/lib/syncfusion.ts` 9), `VITE_DEVELOPER_EMAIL` (`src/lib/developerContact.ts` 3). The Syncfusion value is a license key baked into the bundle when set. It is not a Bedrock or xAI key. The instructor gate names those two.

`XAI_API_KEY` is read only in the Lambda (`amplify/functions/xai-study/callChatModel.ts` 100-109) when `CHAT_PROVIDER=xai`. The function resource sets `CHAT_PROVIDER: 'bedrock'` (`amplify/functions/xai-study/resource.ts` 16). Bedrock invoke is an IAM policy on the function role (`backend.ts` 165-182), not a `VITE_` key.

## Critical findings (severity, file:line, documented method, evidence)

**Critical count: 0.** No current rule lets classmate A read B's `Attempt`, `TutorThread`, or `Flashcard` rows. The draw does not return `needs_edit` or `retire`. No Bedrock or xAI secret is a client variable.

### High — owners can reassign `owner` on private records

- **Severity:** High (cross-tenant write, not a read).
- **File:line:** Every `allow.owner()` model: `amplify/data/resource.ts` 18, 35, 44, 59, 73, 90-93, 107-110, 122, 132, 142, 163, 260. None declare `owner` with a field-level rule.
- **Documented method:** `allow.owner()`. Docs: "By default, owners can reassign the owner of their existing record to another user." The fix shown there is `owner: a.string().authorization(allow => [allow.owner().to(['read', 'delete'])])`.
- **Evidence:** The schema uses the default. A crafted `update` from A, while A still owns the row, can set `owner` to B's `<sub>::<username>`. After that, A is no longer authorized to read it, and B's owner-scoped list includes A's attempt, thread, flashcards, profile, or check-in. A still cannot list B's other rows. The UI never sends `owner` (`src/` has no owner writes except fixture names in `ReportsShell.tsx` 65-97). The API still accepts the field because Amplify adds it.

### Medium — `gradeBankAttempt` AppSync rule is any signed-in user

- **Severity:** Medium (defense in depth). Not an open key oracle while the Lambda check stays.
- **File:line:** `amplify/data/resource.ts` 220 and 226. Check: `amplify/functions/bank-review/handler.ts` 171-177. Rules: `shared/bankReview.ts` 207-234.
- **Documented method:** `allow.authenticated()` on a custom mutation. `allow.owner()` is unsupported on non-model operations, so the schema cannot bind the token to the caller.
- **Evidence:** Schema `required()` only forces a non-null string. HMAC, owner match, expiry, and the id allowlist run only in the Lambda. `DRAW_TOKEN_SECRET` is function env (`backend.ts` 126-130), and an empty secret fails closed (`handler.ts` 57-58).

### Medium — group roles can list the whole study bucket

- **Severity:** Medium. Affects `bank-reviewers` and `cohort-reports`, not every student.
- **File:line:** `amplify/backend.ts` 204-207, attached at 211-215. Object reads for private uploads stay on the caller's identity prefix (`backend.ts` 193-198). Class-library reads are intentional (`backend.ts` 200-202 and `amplify/storage/resource.ts` 14-16).
- **Documented method:** Not an `allow.*` data rule. It is the Cognito group role created for `allow.group` users. `ListBucket` is on the bucket ARN with no `s3:prefix` condition.
- **Evidence:** A user in either group, using the identity-pool role, can list object keys under other identities' `private/materials/` prefixes. `GetObject` on those keys is not granted. Key names (uploaded filenames) are the leak.

### Low — `/bank-review` is not a group route

- **Severity:** Low. Data stays on `allow.group('bank-reviewers')`.
- **File:line:** `src/App.tsx` 88 inside `RequireAuth` (`App.tsx` 74). Page denial is `src/pages/BankReviewPage.tsx` 102-112.
- **Evidence:** Any signed-in student can open the URL and sees the alert. `listBankReviewQueue` still rejects them at AppSync and again at `handler.ts` 329.

### Low — dev report preview is outside `RequireAuth`

- **Severity:** Low. Dev server only. Sample names, not DynamoDB.
- **File:line:** `src/App.tsx` 65-69. Fixture: `src/components/layout/ReportsShell.tsx` 49-100.
- **Evidence:** Production `import.meta.env.DEV` is false, so the route is omitted. It does not call the cohort Lambda.

## Passing checks

- Private student models used by the isolation gate are `allow.owner()` only: `Attempt` 35, `TutorThread` 44, `Flashcard` 59, plus `Material` 18, `CourseChunk` 73, `ErrorLog` 122, `UsageEvent` 132, `FeatureRequest` 142, `StudentProfile` 163, `StudyCheckIn` 260.
- `ClassMaterial` / `ClassChunk` authenticated read is explicit and matches the shared-library comments (76-77, 95, 90-93, 107-110). It does not extend to attempts or tutor threads.
- `BankItem` is group-only (190). Students cannot list `needs_edit` or `retire` through the model or `listBankItemsByCert` (187-189).
- Draw status filter is `valid` only (`handler.ts` 308). Grade drops any id that is not still `valid` (`handler.ts` 162, 198-199). Student JSON omits the key (`shared/bankReview.ts` 102-114).
- `drawToken` is a required GraphQL argument (`resource.ts` 220) and is checked in the Lambda (`handler.ts` 171-177), bound to the caller (`shared/bankReview.ts` 227), and signed with a server secret (`backend.ts` 126-130).
- Review and cohort operations are `allow.group` with a second check in the Lambda (`handler.ts` 329 and 346; `cohort-progress/handler.ts` 70-72). Group names match `defineAuth` (`auth/resource.ts` 16).
- No `allow.publicApiKey()` and no guest rule. Default auth mode is `userPool` (`resource.ts` 371-373). Unauthenticated identities are off (`backend.ts` 47).
- `RequireAuth` covers the student app (`App.tsx` 74-98, `RequireAuth.tsx` 16-18). `/reports` adds `RequireCohortReporter` (`App.tsx` 75-78).
- Client source has no `XAI_API_KEY` and no Bedrock secret. Chat provider on the function is `bedrock` (`xai-study/resource.ts` 16). IAM invoke is on the function role (`backend.ts` 165-182).
- SAML metadata is pinned to account `388691194728` (`backend.ts` 58-59). Public self-signup is blocked at the user pool (`backend.ts` 99-102).
- Cohort scan does not project `payloadJson` (`cohort-progress/handler.ts` 77). Question text stays on the owner-private `Attempt` model.
- `bankReview` IAM can read and write the bank table and write attempts (`backend.ts` 113 and 124) because those custom operations cannot use owner auth. The handler sets `owner` from the caller (`handler.ts` 272) and refuses non-reviewers on review fields (`handler.ts` 320-322).

## Suggested fixes (minimal diff preferred)

1. **Lock `owner` on every private model.** Declare the field and deny client updates, as in the owner docs. Repeat on `Material`, `Attempt`, `TutorThread`, `Flashcard`, `CourseChunk`, `ErrorLog`, `UsageEvent`, `FeatureRequest`, `StudentProfile`, and `StudyCheckIn`. For `ClassMaterial` and `ClassChunk`, the same field rule keeps authenticated readers from changing `owner`; their read of the other fields stays on the model rule.

```ts
owner: a.string().authorization((allow) => [allow.owner().to(['read', 'delete'])]),
```

Do not add `allow.authenticated()` to `Attempt`, `TutorThread`, or `Flashcard`.

2. **Leave `gradeBankAttempt` as `allow.authenticated()`.** `allow.owner()` on that mutation will fail Amplify backend validation. Keep `drawToken` required. Do not move `DRAW_TOKEN_SECRET` to the client. Optional comment at `resource.ts` 226 pointing at `handler.ts` 171.

3. **Prefix-condition the group `ListBucket`.** On the statement at `backend.ts` 204-207, add a condition so list is limited to `private/materials/${cognito-identity.amazonaws.com:sub}/` and `class-library/`. Do not grant `GetObject` on `private/materials/*`.

4. **Optional UI only.** Wrap `/bank-review` the way `/reports` is wrapped, with a `bank-reviewers` outlet. That does not replace the group rule at `resource.ts` 237 and 248.
