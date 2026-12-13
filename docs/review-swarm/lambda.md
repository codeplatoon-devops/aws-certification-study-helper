# LambdaAgent

Static review of `amplify/functions/xai-study`. No product code was changed. No live Bedrock call was made.

## Surface

Chat and embeddings are two different Bedrock runtime operations.

| Call | Documented method | Code |
| --- | --- | --- |
| Practice generation, audit, written grading, tutor, flashcards | [Converse](https://docs.aws.amazon.com/bedrock/latest/userguide/conversation-inference.html) on `bedrock-runtime`. Required `modelId`. Optional `system`, `messages`, `inferenceConfig` (`maxTokens`, `temperature`, `topP`, `stopSequences`). Response text is `output.message.content[].text`. Calling `Converse` requires `bedrock:InvokeModel` on the inference target. An inference profile is a valid `modelId` (profile id or ARN). | `callBedrockConverse` in `amplify/functions/xai-study/callChatModel.ts` 46-90 |
| Query embeddings | [InvokeModel](https://docs.aws.amazon.com/bedrock/latest/userguide/inference-api.html). Required `modelId` and JSON `body`. `contentType` must be `application/json`. `accept` defaults to `application/json`. Titan Text Embeddings V2 body: required `inputText`; optional `normalize` (default true) and `dimensions` (1024, 512, or 256). Response field `embedding` is a float array. See [Titan Embeddings request and response](https://docs.aws.amazon.com/bedrock/latest/userguide/model-parameters-titan-embed-text.html). | `embedQuery` in `amplify/functions/xai-study/handler.ts` 666-701 |

The installed client is `@aws-sdk/client-bedrock-runtime` `^3.1175.0` (`package.json` 31). `client.send(command, options)` accepts `HttpHandlerOptions.abortSignal` and `requestTimeout` (`node_modules/@smithy/types/dist-types/http.d.ts` 99-106). The Converse command does not take an abort signal on the command object. The second argument to `send` is the documented cancellation hook.

`handler.ts` `callXai` (lines 39-47) is a wrapper around `callChatModel`. Every chat field goes through that wrapper.

Deployed function config (`amplify/functions/xai-study/resource.ts` 9-21):

- `timeoutSeconds: 180`
- `memoryMB: 1536`
- `CHAT_PROVIDER=bedrock`
- `CHAT_MODEL` = application inference profile `arn:aws:bedrock:us-east-1:388691194728:application-inference-profile/a0ttekhjs0a6` (`chatProfile.ts` 7)
- `EMBEDDING_MODEL=amazon.titan-embed-text-v2:0`
- `BEDROCK_REGION=us-east-1`

IAM for that role is in `amplify/backend.ts` 159-182: `bedrock:InvokeModel`, `bedrock:InvokeModelWithResponseStream`, `bedrock:Converse`, and `bedrock:ConverseStream` on the Titan v2 foundation-model ARN in the stack region, the Foxtrot profile ARN, and `xai.grok-4.7` in `us-east-1`, `us-east-2`, and `us-west-2`.

Instructor bar used here (`INSTRUCTOR_REVIEW.md` 86-87 and 99): AI with empty materials fails closed or is labeled sample-only; the browser never calls `api.x.ai`; the live Lambda `CHAT_PROVIDER` is `bedrock`.

## Critical findings (severity, file:line, documented method, evidence)

### 1. Critical — `api.x.ai` is still a working chat path

**Where:** `amplify/functions/xai-study/callChatModel.ts` 28-29, 93-120, 155-161.

**Documented method:** Production chat is supposed to be Bedrock `Converse` only. `callXaiHttp` is not that API. It `POST`s `https://api.x.ai/v1/chat/completions` with `Authorization: Bearer ${XAI_API_KEY}` and `response_format: { type: 'json_object' }` (lines 104-119).

**Evidence:** `resolveChatConfig` sets `provider` to `xai` when `CHAT_PROVIDER` lowercases to `xai` (lines 28-29). `callChatModel` then calls `callXaiHttp` (lines 155-161). `resource.ts` 16 sets `CHAT_PROVIDER` to `bedrock`, and any other value except `xai` stays on Bedrock (lines 28-29). The live default does not call xAI. The function that ships still will, as soon as that one env var is set. Nothing in the handler refuses the provider. `callXai.test.ts` 28-67 keeps the path green, including a stall-after-headers abort test against a mocked `fetch`.

That misses `INSTRUCTOR_REVIEW.md` 87 and 99. Line 99 is true about the hosted front-end bundle and the configured env var. It is not true of this Lambda source.

### 2. High — `Converse` timeout does not cancel the request

**Where:** `amplify/functions/xai-study/callChatModel.ts` 59-81 and 142-164. Function ceiling: `resource.ts` 12 (`timeoutSeconds: 180`). Chat budget comments: `handler.ts` 68-72 (`REQUEST_BUDGET_MS = 24_000`).

**Documented method:** `Converse` itself has no client-side abort field. The SDK cancels with `send(command, { abortSignal })` (`HttpHandlerOptions.abortSignal`, smithy `http.d.ts` 99-106). The code comment on lines 59-60 says the client does not take an `AbortSignal`. On `@aws-sdk/client-bedrock-runtime` 3.1175 that is stale: the signal belongs on `send`, not on `ConverseCommand`.

**Evidence:** `client.send` is called with only the command (lines 60-71). A `Promise.race` rejects when the `AbortSignal` later fires (lines 73-81). The HTTP call keeps running. If the signal is already aborted before `addEventListener` (lines 76-79) — realistic when `timeoutMs` is floored to 1000 ms at line 143 and the dynamic `import()` of the SDK is still in flight — the listener never runs. `callBedrockConverse` then waits for the full `Converse` response and returns it. `callChatModel`'s catch (lines 162-164) only turns an abort into a timeout error when that promise rejects. A missed listener is a late success, not a timeout.

`tutorChat` (`handler.ts` 631) and `generateFlashcards` (`handler.ts` 733) call `callXai` with the default 26 s (`callChatModel.ts` 139). Generation and audit pass `remainingMs(started)` (`handler.ts` 244 and 377). The Lambda timeout is still 180 s, so a `Converse` call that escapes the race can run long after AppSync has given up. The 24 s budget is only enforced if the race rejects.

### 3. High — tutor and flashcards do not fail closed

**Where:** `amplify/functions/xai-study/handler.ts` 538-663 and 704-753. Contrast: `validateGeneratedQuestions` in `validation.ts` 92-93 and the generation floor in `handler.ts` 298-304.

**Documented method:** Not a Bedrock request-shape bug. `Converse` will return whatever text the model emits in `output.message.content[].text`. This app's fail-closed bar is `INSTRUCTOR_REVIEW.md` 86: empty materials must not become a silent answer.

**Evidence:** `tutorChat` requires a non-empty `message` and `context` (`handler.ts` 539-540, `requireString` at 26-30). It sends that context to `Converse` (line 631) and returns `parsed.reply` after checking only that the string is non-empty (lines 632-634). Citations are filtered to the catalog (lines 641-654). The reply body is not checked against the course text. `usedSupplement` is hardcoded `false` (lines 661-662). A context value of `"no materials"` passes `requireString` and the model is free to answer from weights. The system prompt asks it not to (lines 601-607). That instruction is not a gate.

`generateFlashcards` has the same shape (lines 705 and 733-753). Any non-empty `front` and `back` are returned. There is no `evidenceQuote` check. Practice generation does fail closed: a question whose quote is not verbatim in the context is dropped (`validation.ts` 92-93), and fewer than `min(3, questionCount)` kept questions throws (`handler.ts` 298-304). Tutor and flashcards never call that validator.

`generateClinicalScenario` does fail closed by always throwing (`handler.ts` 756-759). The schema comment in `amplify/data/resource.ts` 311-314 still says the server generate-verify-retries and returns only verified scenarios. The handler does not do that. The throw is the safe behavior; the comment is wrong.

### 4. High — `InvokeModel` embeddings and the S3 index load have no deadline

**Where:** `amplify/functions/xai-study/handler.ts` 666-689 and 519-528. `amplify/functions/xai-study/retrieval.ts` 335-363.

**Documented method:** `InvokeModel` is a synchronous `bedrock-runtime` call. The user-guide operation has no built-in client timeout. The same `send(..., { abortSignal, requestTimeout })` hook applies. The code passes neither.

**Evidence:** `embedQuery` builds a correct Titan V2 body (`inputText` sliced to 8000 characters, `dimensions: 1024`, `normalize: true`) and calls `InvokeModel` (lines 677-689) with no `AbortSignal` and no `requestTimeout`. `retrieveCourseContext` waits on `loadRagIndex()` and `embedQuery` together (lines 526-529). `fetchIndex` uses `GetObject` with a client created as `new S3Client({})` (retrieval.ts 340-343) and no abort. A hung embed or a hung `GetObject` holds the invocation until the 180 s Lambda timeout (`resource.ts` 12). The 24 s `REQUEST_BUDGET_MS` in `handler.ts` 72 is not applied to this path. `embedQuery` is also its own AppSync field (`handler.ts` 787-788).

## Passing checks

**Converse request matches the documented body.** `callChatModel.ts` 61-69 sends `modelId` (the application inference profile ARN from `resolveChatConfig`, lines 39-42, default `chatProfile.ts` 7), `system: [{ text }]`, one `user` message whose `content` is `[{ text }]`, and `inferenceConfig.maxTokens: 4096`. Those are the documented `modelId`, `system`, `messages`, and `inferenceConfig.maxTokens` fields. `maxTokens` is optional; the SDK documents that omitting it uses the model's maximum (`InferenceConfiguration.maxTokens` in the installed client). Setting 4096 avoids that default. `temperature` is also optional. The code drops the caller's temperature (`_temperature` at line 51, comment at lines 66-67). Omitting it is legal. It means `gradeWrittenAnswers`'s temperature `0` (`handler.ts` 449) never reaches the model. The comment says Grok 4.7 rejects the field. This folder has no test that shows that rejection.

**Converse response parsing matches the documented envelope.** Lines 84-89 read `output.message.content[]` and concatenate `text` blocks, which is the shape in the Converse response example. An empty string throws (`bedrock returned an empty response`).

**InvokeModel embedding body matches Titan V2.** `handler.ts` 668-688 uses model id `amazon.titan-embed-text-v2:0` unless `EMBEDDING_MODEL` is set, region `BEDROCK_REGION` or `AWS_REGION` or `us-east-1`, `contentType` and `accept` of `application/json`, and the documented V2 fields. An empty `embedding` array throws (lines 693-695). `retrieveCourseContext` then refuses a dimension mismatch with the index (`handler.ts` 530-534). `fetchIndex` refuses a manifest `model` that is not the query model (`retrieval.ts` 351-356) and `buildIndex` refuses a chunk-count or vector-byte mismatch (`retrieval.ts` 318-324).

**IAM covers the operation the user guide names.** `Converse` is authorized by `bedrock:InvokeModel` on the target. `backend.ts` 165-181 grants that on the profile ARN and on `xai.grok-4.7` in the three regions the profile comment says it routes to (`backend.ts` 153-156). Titan `InvokeModel` is a separate statement (lines 165-171). The role also has `Converse`, `ConverseStream`, and `InvokeModelWithResponseStream`. The function never calls the two stream APIs.

**Practice-test answer keys fail closed.** `courseFormat` is hardcoded `true` (`handler.ts` 223), so non-MC items are dropped (`validation.ts` 85). Evidence must be a verbatim quote (`validation.ts` 92-93). MC must have four distinct options and a resolved key (`validation.ts` 102-116). All batches failing rethrows the first error (`handler.ts` 278-281). A short quiz under the minimum of 3 throws (`handler.ts` 298-304). `compareAudit` treats a missing row, a non-letter, or an out-of-range letter as not verified (`validation.ts` 178-193). A failed audit batch is stored as `verified: false` (`handler.ts` 385-395), not as a pass. Written grading returns null when any key-point verdict is missing (`validation.ts` 360) and `gradeWrittenAnswers` throws if any item is still ungraded (`handler.ts` 507-510). `criticalError: true` caps the score at 50 (`validation.ts` 364-366).

**Prompt-injection hardening on the graded and audited text.** `escapeForPrompt` encodes `&`, `<`, and `>` (`validation.ts` 252-254) and the audit and grade prompts wrap student text in tags (`handler.ts` 356-358 and 422-428).

**Secrets are not written by a logger in this package.** There is no `console.*` in `amplify/functions/xai-study`. `XAI_API_KEY` is read into a header (`callChatModel.ts` 100-109) and is not interpolated into a success log. The missing-key error does not include the value (lines 101-102). The xAI HTTP error path redacts `Bearer …` and `xai-…` before slicing 400 characters (lines 17-21 and 122-125). The handler redacts `xai-…` again on every thrown message (`handler.ts` 33-35 and 791-794). Bedrock uses the Lambda role, not a client API key (`resource.ts` 6-7). The profile ARN and account id in `chatProfile.ts` 7 are identifiers, not credentials.

## Suggested fixes (minimal diff preferred)

1. **Remove the xAI branch.** Delete `callXaiHttp` and the `provider === 'xai'` return in `callChatModel.ts` 155-161. In `resolveChatConfig`, if `CHAT_PROVIDER` is set and is not `bedrock`, throw. Do not call `fetch`. Update `callXai.test.ts` 28-67 so they expect that throw instead of mocking `api.x.ai`. Leave `resource.ts` 16 as `CHAT_PROVIDER=bedrock`.

2. **Cancel `Converse` with the SDK signal.** Replace the race at `callChatModel.ts` 73-81 with `client.send(command, { abortSignal: signal })`. Before `send`, if `signal.aborted`, throw. Keep the existing timer in `callChatModel` (lines 142-143). Apply the same `abortSignal` to `InvokeModel` in `embedQuery` (`handler.ts` 682) and to the S3 `GetObject` calls in `fetchIndex` (`retrieval.ts` 343-359), using the caller's remaining budget. `retrieveCourseContext` should pass that budget in.

3. **Stop paying for 180 s after AppSync is gone.** `resource.ts` 12 is sized for a generate-plus-verify loop that `generateClinicalScenario` no longer runs (`handler.ts` 756-759). Drop `timeoutSeconds` to just above the AppSync limit the comments already assume (~30 s at `handler.ts` 68), after the abort signals in fix 2 exist. A cold start that loads the RAG index may need a measured number rather than 180. Do not leave 180 as a backstop for calls the race failed to cancel.

4. **Fail closed on tutor and flashcards.** Reject `tutorChat` and `generateFlashcards` when `context` has no `[src-` block (the tag `assembleContext` emits, `retrieval.ts` 238). For flashcards, require an `evidenceQuote` and run it through `quoteGroundedInContext` the way `validateGeneratedQuestions` does (`validation.ts` 92-93); drop cards that fail; throw if none remain. For tutor, that quote check is a poor fit for a free-form reply. The minimum gate is: no source tag, no model call.

5. **Do not widen error text.** Keep the handler from appending raw SDK or HTTP bodies. `callChatModel.ts` 122-125 already puts 400 characters of the xAI body on the thrown `Error`, which AppSync returns to the client and Lambda writes to the log group. After fix 1 that path is gone. For Bedrock, throw a fixed code (`bedrock chat failed`, `bedrock chat timed out`) and leave the SDK message in a metric, not in `Error.message`. Extend `handler.ts` 33-35 only if something still echoes `Bearer` or an AWS session token; today the Bedrock path has no `Bearer` header to leak.

6. **Optional, separate from the above.** `backend.ts` 159-164 grants `InvokeModelWithResponseStream` and `ConverseStream`. This function never streams. Dropping those two actions is least privilege, not a behavior fix. Serving the previous RAG index after a failed refresh (`retrieval.ts` 376-380) hides a broken index for another `MANIFEST_TTL_MS` (line 308). Rethrowing when the refresh fails is the fail-closed alternative; it will 500 retrieval until S3 works again.
