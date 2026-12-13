# GradingBankAgent

## Surface

Reviewed the bank grading contract against `INSTRUCTOR_REVIEW.md` attack cases 2–4 (`INSTRUCTOR_REVIEW.md` 82–85) and the provenance rules at `INSTRUCTOR_REVIEW.md` 38.

| Piece | Role |
| --- | --- |
| `shared/grading.ts` | Objective set-equality grader used for results, history rescore, export |
| `shared/questionBank.ts` | CSV parse gate and manifest `drawableItems` filter |
| `shared/bankReview.ts` | Stored-item grader, student payload (no key), draw-token HMAC |
| `question-banks/SCHEMA.md`, `VALIDATION.md` | Contributor contract and status lifecycle |
| `scripts/validate-question-banks.ts` | `npm run validate:banks` (`package.json` 11) |
| `amplify/functions/bank-review/handler.ts` | Live Practice draw and submit. Not in the file list, but it is the only caller that can serve or refuse `needs_edit` / `retire` |

Practice does not read `question-banks/` or call `drawableItems`. That helper is referenced only from `shared/questionBank.test.ts` 13–14 and 178–194. The student path is `drawValidBankQuestions` (`amplify/data/resource.ts` 202–210, `handler.ts` 297–316).

## Critical findings (severity, file:line, documented method, evidence)

### 1. Critical — saved single-select bank items are ungradable, so history replaces the Lambda score

**Contract.** Bank scoring is deterministic, including multi-select set equality (`INSTRUCTOR_REVIEW.md` 10, 85; `shared/grading.ts` 6–9). A length-1 key is still a set of one. `INSTRUCTOR_REVIEW.md` 38 says grading writes the score for the ids in the draw token.

**What submit stores.** `saveBankAttempt` copies the client `type` and writes only `correctIndexes`. It does not write `correctIndex` or `correctAnswer` (`handler.ts` 252–258). Single-select rows are `type: 'multiple_choice'` because `toStored` sets `multiSelect` from `correctIndexes.length > 1` (`handler.ts` 110) and `toStudentBankQuestion` maps that flag to `multiple_choice` (`shared/bankReview.ts` 110).

**What the second grader does.** `isObjectiveCorrect` uses the multi-select set path only when `type === 'multi_select'` or `correctIndexes.length > 1` (`shared/grading.ts` 205–207). A single keyed index fails that test. `expectedIndex` then reads `correctIndex` and `correctAnswer` only (`shared/grading.ts` 190–195) and returns `-1`. `isObjectiveCorrect` returns `null` (`shared/grading.ts` 209–210). `scoreAttempt` drops `null` from the denominator (`shared/grading.ts` 268–270). `correctOptionText` uses the same `> 1` test (`shared/grading.ts` 219), so the key text is blank too (`shared/grading.ts` 227–229).

`withCorrectedScore` rescores the payload and, when the new totals differ, overwrites `scorePercent`, `mcCorrect`, and `mcTotal` (`src/lib/attempts.ts` 124–140). History, dashboard, tutor, flashcards, review, progress, and attempt detail all go through that function (`src/lib/attempts.ts` 143–144; `src/pages/AttemptDetailPage.tsx` 57 and 214).

Honest mixed draw, no tampering:

- 3 single-select correct, 1 single-select wrong, 1 multi-select correct.
- Lambda `gradeStoredBankAnswer` scores 4/5 = 80 (`shared/bankReview.ts` 146–149; `handler.ts` 197–204).
- Rescore ignores every single-select (no `correctIndex`) and keeps the multi-select, so the displayed result becomes 1/1 = 100.

The opposite mix (4 singles correct, 1 multi-select wrong) displays as 0/1 = 0 instead of 80. Submit-time results can still look right because `attachBankKeys` adds `correctIndex` only in memory (`src/pages/PracticeTestPage.tsx` 171–179). That field is never what DynamoDB stores.

**Test that misses it.** `shared/grading.test.ts` 192–226 builds singles with `correctIndex: 0`. That is not the object `saveBankAttempt` writes. The test stays green while history is wrong.

### 2. Critical — the draw token does not bind the saved question list, so a subset or a retyped item changes the score

**Contract.** `INSTRUCTOR_REVIEW.md` 38: grading returns keys and writes the score only for the ids in the token. `verifyDrawToken` checks HMAC, owner, expiry, and a non-empty id list (`shared/bankReview.ts` 207–234). `gradeBankAttempt` grades only those ids and skips a non-`valid` row (`handler.ts` 171–200).

**Gap.** The signed claims are `{ owner, exp, ids }` (`shared/bankReview.ts` 185–204). They do not cover `questionsJson`. `saveBankAttempt` keeps a client question only when its id is in the graded results (`handler.ts` 244–260). Omitting an id drops that question from `payloadJson` while `scorePercent` / `mcCorrect` / `mcTotal` still reflect every token id (`handler.ts` 274–277, 280–287). `withCorrectedScore` then scores only the questions that remain (`src/lib/attempts.ts` 124–140).

A student who is unsure can leave those items out of `questionsJson`. After finding 1 is fixed, the rescore still becomes “percent correct among the items I chose to store.” Setting `type` to `written` does the same today: `scoreSavedQuestions` copies `row.type` (`shared/grading.ts` 321) and `scoreAttempt` does not treat `written` as objective (`shared/grading.ts` 266–278). Ungraded written items are outside `gradedN` (`shared/grading.ts` 282–284).

The token tests cover owner mismatch, expiry, and a flipped signature (`shared/bankReview.test.ts` 69–86). They do not cover a payload that drops a signed id.

### 3. Medium — `validate:banks` does not enforce the drawable-status rule its comment claims

**Contract.** Only `valid` is drawable (`question-banks/SCHEMA.md` 33 and 42; `INSTRUCTOR_REVIEW.md` 23 and 38). `needs_edit` and `retire` stay in the table and are not returned (`INSTRUCTOR_REVIEW.md` 38 and 84). `VALIDATION.md` 9 and 38 put those statuses in `validated/<cert>/manifest.json` and say Practice reads that tree. Those two docs disagree about whether a validated manifest may contain non-`valid` rows. The live gate is the Lambda, not the folder.

**Code.** `drawableItems` keeps `status === 'valid'` only (`shared/questionBank.ts` 303–310). The unit test includes `pending_review`, `retire`, and `needs_edit` and expects only the valid id (`shared/questionBank.test.ts` 178–191). Production never calls `drawableItems`.

`scripts/validate-question-banks.ts` 77–90 rejects `pending_review` in the validated manifest and rejects a `valid` item with no `file` (`scripts/validate-question-banks.ts` 92–96). It does not reject `needs_edit` or `retire`, does not check that `counts` match `items`, and does not check that a `valid` item’s `file` exists. The comment at `scripts/validate-question-banks.ts` 77 says non-valid rows must not be listed as published. The code does not do that.

Attack case 3 still holds on the live path: `drawValidBankQuestions` queries `status = valid` (`handler.ts` 308) and `getValidItem` returns null unless `stored.status === 'valid'` (`handler.ts` 162). `gradeStoredBankAnswer` itself never reads `status` (`shared/bankReview.ts` 132–155). A caller that passed a `needs_edit` item would grade it and return the key. The Lambda does not do that.

### 4. Low — choice arrays accept non-strings

**Contract.** `correct_choices` and `incorrect_choices` are JSON arrays of strings (`question-banks/SCHEMA.md` 9–10 and 28–29). Malformed JSON or an empty stem is rejected (`INSTRUCTOR_REVIEW.md` 83 and 98).

`parseJsonArray` rejects non-arrays and invalid JSON (`shared/questionBank.ts` 67–77). It then `String(x)` on every element, so `[1, {"a":1}]` becomes `"1"` and `"[object Object]"`. `parseBankRow` rejects an empty stem (`shared/questionBank.ts` 120–121) and bad JSON (`shared/questionBank.ts` 128–132). Tests cover empty stem and `'not-json'` (`shared/questionBank.test.ts` 73–77). They do not cover a non-string element. `validate-question-banks.ts` 63–71 fails the process on `parseBankRow` errors. Ingest skips a bad row and still writes other rows as `pending_review` (`scripts/ingest-question-banks.ts` 82–99). That matches “reject or `pending_review` only.”

## Passing checks

### Multi-select set equality (attack case 4)

Documented method: order-independent set equality, no partial credit (`shared/grading.ts` 6–9 and 61–64; `question-banks/SCHEMA.md` 32; `question-banks/VALIDATION.md` 10; `INSTRUCTOR_REVIEW.md` 85).

`isMultiSelectCorrect` maps texts to indexes, collapses duplicates, and requires the sorted index arrays to be equal (`shared/grading.ts` 70–84). One of two is false, both are true, both plus an extra option is false, order does not matter, empty is false (`shared/grading.test.ts` 150–164). `scoreAttempt` counts a partial multi-select as wrong inside the same denominator (`shared/grading.test.ts` 212–225: one of two on `m2` yields 4/5).

`gradeStoredBankAnswer` is the submit grader. It compares normalized text sets, requires equal size, and requires every selected text to be in the key (`shared/bankReview.ts` 131–149). One of two and an empty answer are false (`shared/bankReview.test.ts` 60–61). Both correct texts after a shuffle are true (`shared/bankReview.test.ts` 52–58). There is no partial-credit branch. The bank test does not assert the extra-option case; the size check at `shared/bankReview.ts` 148 is the same rule as `shared/grading.ts` 83.

`parseBankRow` sets `multiSelect` when `correct_choices.length > 1` (`shared/questionBank.ts` 101–103 and 176–177) and rejects a “Choose TWO” / “Choose THREE” stem whose correct count differs (`shared/questionBank.ts` 93–98 and 164–174; `shared/questionBank.test.ts` 53–71). Duplicate option text after `normalizeAnswerText` is rejected (`shared/questionBank.ts` 155–161; `shared/questionBank.test.ts` 80–85), so the text-set grader cannot collapse two different choices into one key.

### `needs_edit` / `retire` are not served (attack case 3)

Documented method: Practice draws only `status=valid`; grading ignores any other status (`INSTRUCTOR_REVIEW.md` 38 and 84; `question-banks/SCHEMA.md` 42).

`drawValidBankQuestions` samples `queryByStatus(cert, 'valid', 2000)` and strips the key with `toStudentBankQuestion` (`handler.ts` 308–309; `shared/bankReview.ts` 102–114). `getValidItem` drops anything whose status is not `valid` (`handler.ts` 153–163). `toStudentBankQuestion` returns id, type, stem, options, and tags only (`shared/bankReview.ts` 108–114). The omit test is `shared/bankReview.test.ts` 43–49. Students do not get model read of `BankItem`; the group rule is `allow.group('bank-reviewers')` (`amplify/data/resource.ts` 165–190).

Putting a CSV in `question-banks/validated/` does not by itself serve it. Practice never reads that directory.

### Malformed CSV is rejected (attack case 2)

Documented method: empty stem or invalid JSON does not become a student item (`INSTRUCTOR_REVIEW.md` 83 and 98; `question-banks/SCHEMA.md` 24–31).

`parseBankRow` returns `ok: false` for an empty stem, a non-integer `question_number`, a non-array, invalid JSON, an empty correct list, fewer than two options, duplicate normalized options, a Choose-N mismatch, and a bad `cert` (`shared/questionBank.ts` 118–182). `validate-question-banks.ts` 63–71 counts each failure and exits 1 (`scripts/validate-question-banks.ts` 100–102). Header check is `assertRequiredHeaders` (`shared/questionBank.ts` 284–287; `scripts/validate-question-banks.ts` 57–61).

### Draw token

`signDrawToken` builds `{ owner, exp: now + 4h, ids }` with trimmed, de-duplicated, sorted ids, then `base64url(JSON) + '.' + HMAC-SHA256` (`shared/bankReview.ts` 182–205). `verifyDrawToken` rejects a missing piece, a bad HMAC (`timingSafeEqual` after a length check), a bad payload, a different owner, `exp < now`, and an empty id list (`shared/bankReview.ts` 207–234). Tests: `shared/bankReview.test.ts` 69–88. `DRAW_TOKEN_SECRET` is read only in the Lambda (`handler.ts` 56–59). The payload is not encrypted; anyone who holds the token can read the question ids. They cannot change them without the secret.

## Suggested fixes (minimal diff preferred)

1. **Grade a length-1 `correctIndexes` array.** In `isObjectiveCorrect` and `correctOptionText`, treat any non-empty `correctIndexes` as the key (`shared/grading.ts` 205 and 219: change `> 1` to `>= 1`). A one-element set is already what `isMultiSelectCorrect` implements. Add a fixture shaped like the saved row: `type: 'multiple_choice'`, `correctIndexes: [0]`, no `correctIndex`, no `correctAnswer`. Assert the right option is correct, the other option is wrong, and `correctOptionText` returns that option. That one comparison is the history bug.

2. **Persist every token id from the server item.** In `saveBankAttempt`, require the client id set to equal `ticket.ids`. For each id, load the stored item (already done via `getValidItem`), require `options` to be a permutation of the stored options, and force `type` from `item.multiSelect`. If the check fails, refuse the save. Do not let `withCorrectedScore` publish a total when `objectiveTotal` is below the stored `mcTotal`.

3. **Make the validator match SCHEMA rule 8 or match VALIDATION.md, not neither.** Either fail `validated/*/manifest.json` items whose status is not `valid`, or change `question-banks/SCHEMA.md` 33 so it says the manifest may list `needs_edit` and `retire` and only `drawableItems` / the Lambda may serve `valid`. Delete or rewrite the comment at `scripts/validate-question-banks.ts` 77 so it describes the `pending_review` check that is actually there.

4. **Reject non-strings in `parseJsonArray`.** If an element is not a string, return `ok: false` instead of `String(x)` (`shared/questionBank.ts` 73).
