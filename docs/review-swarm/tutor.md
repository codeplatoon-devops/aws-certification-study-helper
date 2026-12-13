# TutorAgent

Reviewed 2026-12-13 from source only. No product code was changed. No live network capture was taken. Claims below are file:line from this tree.

## Surface

The tutor page builds a context string in the browser, then calls the Amplify custom mutation `tutorChat`. The study Lambda sends that string to Amazon Bedrock Converse when `CHAT_PROVIDER` is `bedrock`.

| Step | Where |
| --- | --- |
| Load personal + class extracts | `src/pages/TutorPage.tsx` 386 calls `listStudyMaterials` (`src/lib/listAll.ts` 50-63) |
| Assemble tools | `src/lib/tutorTools.ts` `runTutorTools` 65-206 |
| RAG | `src/lib/ragContext.ts` `selectRagContext` 52-97, then lexical `src/lib/materialContext.ts` `selectMaterialContext` 91-210 |
| Bank-note gap fill | `shared/officialKnowledge.ts` `searchOfficialKnowledge` 55-64 |
| Mutation | `src/pages/TutorPage.tsx` 277-290 → `amplify/data/resource.ts` 285-298 → `amplify/functions/xai-study/handler.ts` 772-773 `tutorChat` 538-664 |
| Model | `handler.ts` 39-46 `callXai` → `amplify/functions/xai-study/callChatModel.ts` 135-167 |
| Persist thread | `TutorPage.tsx` 326-346 `TutorThread.create` / `update` |

Documented methods used as the yardstick:

1. **Amplify Gen 2 custom mutation.** `a.mutation().arguments().returns().authorization().handler(a.handler.function(fn))` makes the Lambda the AppSync resolver. The client calls `client.mutations.<name>(...)`. Authorization on a non-model operation is static (`allow.authenticated()`). `allow.owner()` is not supported on `a.mutation()`. Source: [Add custom queries and mutations](https://docs.amplify.aws/react/build-a-backend/data/custom-business-logic/) (function-handler example: define the mutation with `a.handler.function(...)`) and [Customize authorization rules, Non-model authorization rules](https://docs.amplify.aws/react/build-a-backend/data/customize-authz/) (“Dynamic authorization rules such as `allow.owner()` are not supported for non-model types”). Same pattern is in the Amplify skill reference `functions-and-api.md` (“Custom Queries and Mutations”).
2. **Amplify owner records.** `allow.owner()` on `a.model()` adds an `owner` field. The stored value is `<sub>::<username>`. Owners can reassign `owner` unless the field is limited with field-level auth. Source: [Per-user / per-owner data access](https://docs.amplify.aws/react/build-a-backend/data/customize-authz/per-user-per-owner-data-access/).
3. **Bedrock `Converse`.** `BedrockRuntime.Client.converse` takes `modelId` (foundation model, inference profile id, or inference profile ARN), `messages`, optional `system`, and `inferenceConfig` (including `maxTokens`). The call needs `bedrock:InvokeModel` on the inference target. Source: [converse](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_Converse.html) (botocore reference captured the same contract: messages + `modelId` + other fields; permission `bedrock:InvokeModel`).

`INSTRUCTOR_REVIEW.md` attack 5 (line 86): empty materials must fail closed or show a labeled sample, with no silent hallucination path. Attack 6 (line 87): the network path must not be `api.x.ai`.

## Critical findings (severity, file:line, documented method, evidence)

### 1. Critical — empty materials do not fail closed, and the sample label cannot appear

**Documented method.** Attack 5 is a product gate, not an AWS API. The custom mutation is still the right place to enforce it: `a.handler.function` runs only the Lambda you write (`handler.ts` 762-773). AppSync does not inspect whether `context` is real course text.

**Evidence.**

- Ready uploads with no text yield an empty string, `usedSample: false`, retrieval `enhanced-lexical` (`src/lib/materialContext.ts` 104-116). A repo search finds no `usedSample: true` and no `retrieval: 'sample'`. The “labeled sample” branch is dead.
- `selectRagContext` still returns that empty fallback when the server index returns no text or throws (`src/lib/ragContext.ts` 84-96). `usedSample` stays false on the semantic hit path too (72-75).
- `runTutorTools` always appends a non-empty instruction, including “No ready course materials…” (`src/lib/tutorTools.ts` 110-119), then `joinTutorContext` (`src/lib/tutorContext.ts` 11-12). That string is what the page sends.
- `TutorPage` always calls `tutorChat` with `tools.context` (`src/pages/TutorPage.tsx` 260-290). It never checks that a source block exists.
- `requireString` only rejects a blank string (`handler.ts` 26-30, 540). The filler instruction passes. `callXai` runs unconditionally (`handler.ts` 631).
- The system prompt asks the model to say it cannot find an answer (`handler.ts` 603-607). That is a request to the model, not a closed gate. A reply with zero citations is returned (`handler.ts` 633-663). The page shows that reply (`TutorPage.tsx` 306-318). `CitationList` renders nothing when the array is empty (`TutorPage.tsx` 87-88).
- The badge treats every non-sample lexical result as “Your materials” (`TutorPage.tsx` 587-594). Empty materials take that badge because `usedSample` is false and retrieval is `enhanced-lexical`.

A question with no bank-note token overlap still hits the model. A question that overlaps `officialKnowledge.json` is worse for the attack: `searchOfficialKnowledge` injects up to three facts whenever one token scores above zero (`shared/officialKnowledge.ts` 55-63; wired at `tutorTools.ts` 90-108) and the model is told to answer from those notes (`tutorTools.ts` 119, `handler.ts` 605-607). That is neither fail-closed nor a labeled sample. The badge still says “Your materials”.

### 2. Critical — the Lambda does not ground the reply, and any signed-in caller supplies `context`

**Documented method.** Non-model `tutorChat` can only use `allow.authenticated()` (`amplify/data/resource.ts` 285-298). [Non-model authorization rules](https://docs.amplify.aws/react/build-a-backend/data/customize-authz/) say `allow.owner()` is invalid here, so per-user grounding has to happen inside the function. Practice generation does that kind of check. Tutor chat does not.

**Evidence.**

- `tutorChat` reads `message`, `context`, `historyJson`, `studentContext`, and `sourcesJson` from the event arguments (`handler.ts` 538-599). It never reads `Material`, `ClassMaterial`, or the caller’s `identity`.
- The user prompt pastes `context` in full, sliced to 24,000 characters (`handler.ts` 612-615), then trusts `parsed.reply` (`handler.ts` 632-634).
- Practice items must contain a verbatim evidence quote (`amplify/functions/xai-study/validation.ts` 92-93: “evidence quote not found verbatim in course text”). `tutorChat` has no equivalent. Citations are optional. When `sourcesJson` is missing or empty, `catalogIds.size === 0` and any non-empty `sourceId` the model emits is kept (`handler.ts` 641-654).
- The page does send a catalog (`TutorPage.tsx` 289, `src/lib/tutorSources.ts` 66-74) and drops unknown ids in the UI (`tutorSources.ts` 51-52). A direct `tutorChat` call can omit `sourcesJson`, pass a fabricated `context`, and receive a normal reply. The UI path depends on the model obeying the prompt.

That is the silent hallucination path attack 5 names, plus a bypass that does not need empty materials.

### 3. High — a shared S3 index can answer when the student’s material lists are empty

**Documented method.** Same custom mutation. Retrieval is application code, not an Amplify RAG feature.

**Evidence.** `selectRagContext` calls `retrieveCourseContext` before it looks at `materials` (`src/lib/ragContext.ts` 57-82). The Lambda loads `s3://$RAG_BUCKET/rag-index/` (`amplify/functions/xai-study/retrieval.ts` 335-338, 366-368; bucket grant `amplify/backend.ts` 140-150). A non-empty `payload.context` returns `retrieval: 'semantic'` and `usedSample: false` (`ragContext.ts` 72-82) even when `listStudyMaterials` returned `[]`. The badge then says “Semantic retrieval” (`TutorPage.tsx` 591-592), which does not say the text came from the shared index rather than the student’s uploads. `backend.ts` 143 says student uploads are not under that prefix.

If the index is missing, this path throws and falls through to finding 1. It does not, by itself, fail closed.

### 4. Medium — `TutorThread.owner` can be reassigned

**Documented method.** [Per-user / per-owner data access](https://docs.amplify.aws/react/build-a-backend/data/customize-authz/per-user-per-owner-data-access/): `allow.owner()` stores `<sub>::<username>` and, by default, “owners can reassign the owner of their existing record to another user.” The documented fix is field-level auth so `owner` allows only `read` and `delete`.

**Evidence.** `TutorThread` is owner-only and does not declare or lock `owner` (`amplify/data/resource.ts` 37-44). Default auth mode is `userPool` (`resource.ts` 369-373). The page lists, creates, and updates through the data client (`TutorPage.tsx` 201-203, 327-341) and does not send `authMode`. Normal reads stay owner-scoped. An owner can still `update` `owner` to another identity and push `messagesJson` (full transcript, citations, tool names) into that person’s thread list. The Lambda never writes threads, so it does not close this hole.

### 5. Medium — chat history roles are not constrained

**Evidence.** `historyJson` entries keep whatever `role` string the client sends (`handler.ts` 546-556), then the whole array is interpolated into the single Converse user message (`handler.ts` 617-618, `callChatModel.ts` 64). It does not become a Converse `system` block. A caller can still plant instructions above the current question. The page only sends the open thread’s prior `{role, content}` (`TutorPage.tsx` 280-285), capped at 24 turns server-side (`handler.ts` 556).

## Passing checks

- **Page path is AppSync, not `api.x.ai`.** `TutorPage.tsx` 277 calls `dataClient.mutations.tutorChat`. `src/` has no `api.x.ai`, `XAI_API_KEY`, or `CHAT_PROVIDER`. This is a code reading, not a network capture.
- **Deployed function env selects Bedrock.** `amplify/functions/xai-study/resource.ts` 15-17 sets `CHAT_PROVIDER: 'bedrock'` and `CHAT_MODEL` to the application inference profile ARN in `chatProfile.ts` 6-7. `resolveChatConfig` defaults to `bedrock` when the env var is unset (`callChatModel.ts` 28-42). `callXai.test.ts` 6-19 asserts that default.
- **Bedrock call matches `Converse`.** When `provider === 'bedrock'`, `callChatModel` uses `BedrockRuntimeClient` and `ConverseCommand` with `modelId`, `system`, one user `messages` entry, and `inferenceConfig.maxTokens: 4096` (`callChatModel.ts` 46-70, 145-153). `maxTokens` is set. IAM on the function allows `bedrock:InvokeModel`, `bedrock:Converse`, and the profile plus `xai.grok-4.7` foundation-model ARNs (`amplify/backend.ts` 159-182), which matches the `converse` permission note.
- **`api.x.ai` is an escape hatch, not the default branch.** `fetch('https://api.x.ai/v1/chat/completions'` runs only inside `callXaiHttp` (`callChatModel.ts` 93-104), which `callChatModel` reaches only when `resolveChatConfig().provider === 'xai'` (`callChatModel.ts` 145-160). That requires `CHAT_PROVIDER=xai`. The function resource does not set that value.
- **Client citation display ignores unknown ids.** `resolveCitations` skips ids missing from the tool catalog (`src/lib/tutorSources.ts` 38-52).
- **Lexical fallback does not invent a textbook.** No ready extract means `context: ''` (`materialContext.ts` 108-116). There is no bundled sample chapter on this path.
- **Bank notes can be empty.** Zero content tokens, or no overlapping fact, returns `[]` (`officialKnowledge.ts` 55-63).
- **Thread storage is an owner model.** `allow.owner()` on `TutorThread` (`resource.ts` 37-44) matches the owner strategy. The page does not query by another user’s id.
- **Personalization is not copied into the 24k course window.** `studentContext` is a separate argument (`tutorTools.ts` 193-199, `TutorPage.tsx` 286-288). `studentFocusBlock` only points at it (`tutorContext.ts` 3-8). `tutorContext.test.ts` 6-17 locks that split.
- **A failed send does not keep a phantom user turn.** If the mutation throws before persist, the page restores the prior transcript (`TutorPage.tsx` 366-371).

## Suggested fixes (minimal diff preferred)

1. **Fail closed before `callXai`.** In `tutorChat`, if the context has no catalogued `src-*` block whose kind is `course` or `external`, throw a fixed error such as “No study material is loaded. Add a file on Materials.” Do not call the model. On the client, skip `tutorChat` when `tagged.context` is empty and `bankFacts.length === 0`, and show that same sentence. Delete or stop rendering the “Your materials” badge unless `matchedCount > 0` or retrieval is semantic with a non-empty context (`TutorPage.tsx` 587-594).
2. **Require a resolved citation.** After the catalog filter (`handler.ts` 641-654), if `citations.length === 0`, replace `reply` with the fail-closed sentence and return no follow-ups. Treat an empty `sourcesJson` as an empty catalog, not as “allow every source id” (the `catalogIds.size === 0` clause at line 653).
3. **Do not let a weak bank note unlock an otherwise empty upload.** Call `searchOfficialKnowledge` only when `tagged.context` is non-empty and `excerptLooksCutOff` is true, or require a higher score than `> 0` (`officialKnowledge.ts` 60). One shared token is enough today.
4. **Label the shared index.** If `retrieval === 'semantic'`, badge text should say the course index, not the student’s files. If both material lists are empty and the index returns no text, finding 1 applies.
5. **Lock thread ownership.** On `TutorThread`, add the implicit `owner` field with `.authorization((allow) => [allow.owner().to(['read', 'delete'])])` as in the per-owner doc. Leave model-level `allow.owner()` as it is (`resource.ts` 37-44).
6. **Allow only `user` and `assistant` in `historyJson`** (`handler.ts` 546-556). Drop anything else before it is pasted into the user message.

A `/code-review` pass fits after those gates exist and before the next instructor walk of attack 5. The review should check one empty-materials send (no model call, no “Your materials” badge) and one direct `tutorChat` with a fake `context` and no `sourcesJson` (rejected or citation-stripped).
