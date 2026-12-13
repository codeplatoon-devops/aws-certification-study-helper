# FlashcardsAgent

Static review only. No product code was changed. No second Cognito user was signed in for this pass. The classmate read is a rule walk, plus the earlier hosted check recorded in `FIT_FOR_BUSINESS.md`.

## Surface

| Piece | Where | Role |
| --- | --- | --- |
| Deck, generate, draft, rate | `src/pages/FlashcardsPage.tsx` | Only page that creates `Flashcard` rows |
| Scheduler | `src/lib/sm2.ts` | `initialSm2`, `applySm2` |
| Same scheduler, second caller | `src/pages/ReviewPage.tsx` | Rates due cards; does not create them |
| Model auth | `amplify/data/resource.ts` 46-59 | `Flashcard` |
| Generation mutation | `amplify/data/resource.ts` 300-309, `amplify/functions/xai-study/handler.ts` 704-753 | Returns JSON drafts. Does not read or write `Flashcard` |
| Instructor gate | `INSTRUCTOR_REVIEW.md` 24 | Attempts/tutor/flashcards are `allow.owner()`; classmate A cannot read B's attempts |
| Material picker | `src/lib/listAll.ts` 46-62 | Personal materials plus class-library rows |

`src/` calls `Flashcard.list` from three pages (`FlashcardsPage.tsx` 45, `ReviewPage.tsx` 27, `ProgressPage.tsx` 31). Only `FlashcardsPage.tsx` 244 calls `Flashcard.create`. Updates are `FlashcardsPage.tsx` 295 and `ReviewPage.tsx` 93. No Lambda scans the flashcard table. `cohort-progress/handler.ts` 74-85 scans attempts and profiles only.

There is no `src/lib/sm2` test file. A repo search for `applySm2` / `initialSm2` under `*.test.ts` returns nothing.

## Critical findings (severity, file:line, documented method, evidence)

**Critical count: 0.** Nothing here lets classmate A read B's flashcards. The scheduler does not implement SM-2. That is a High correctness miss, not an isolation break.

### 1. High — the scheduler is not SM-2

**Documented method.** `src/lib/sm2.ts` 1 calls these helpers "Minimal SM-2". Lines 21-24 say "Apply SM-2 style update" and map `again=1`, `hard=3`, `good=4`, `easy=5`. `src/pages/ReviewPage.tsx` 155 tells the student "SM-2 review for cards due today."

Published SM-2 (P.A. Wozniak, Algorithm SM-2; the same constants are in every faithful port):

- Start with EF = 2.5.
- I(1) = 1, I(2) = 6, and for n > 2, I(n) = I(n-1) * EF, using the EF from before this repetition's update.
- EF' = EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)), then floor EF at 1.3.
- If q < 3, start the item over at the beginning of that schedule (next interval is I(1) = 1). The same writeup also says to do that "without changing the E-Factor." A later sentence says to modify EF after every repetition, so the failure case is ambiguous in the paper. The interval constants are not ambiguous.
- There is no Hard × 0.8 and no Easy × 1.3 or extra +0.15 EF.

**What the code does** (`src/lib/sm2.ts` 31-52), run from `initialSm2` (`ease` 2.5, `intervalDays` 0, `repetitions` 0) at `2026-01-01T00:00:00.000Z`:

| Rating | ease | intervalDays | repetitions | Due |
| --- | ---: | ---: | ---: | --- |
| good | 2.50 | 1 | 1 | 2026-01-02 |
| easy | 2.75 | 1 | 1 | 2026-01-02 |
| hard | 2.36 | 1 | 1 | 2026-01-02 |
| again | 1.96 | 0 | 0 | 2026-01-01 (still due) |

Second review after one Good (`repetitions === 1` hits line 36):

| Rating | intervalDays | SM-2 I(2) |
| --- | ---: | ---: |
| good | 3 | 6 |
| easy | 4 (`round(3 * 1.3)`) | 6 |
| hard | 2 (`round(3 * 0.8)`) | 6 |

A third Good from that state is `round(3 * 2.5) = 8` days (`sm2.ts` 37). SM-2's third Good is `round(6 * 2.5) = 15`.

Line-by-line:

- Line 14 sets the initial ease to 2.5. That matches SM-2.
- Line 35 sets the first success interval to 1. That matches I(1).
- Line 36 sets the second success interval to **3**, not 6.
- Line 37 uses the pre-update ease for later intervals. That part of the order matches SM-2.
- Lines 41-44 apply the SM-2 ease coefficients and the 1.3 floor. On `again` (quality 1) this still runs, so ease falls from 2.5 to 1.96. That follows the "modify EF after every repetition" sentence and ignores "without changing the E-Factor" when q < 3.
- Line 33 sets a failed card to **0** days, so `dueAt` stays at `now` (`sm2.ts` 54). SM-2's restart interval is 1 day. The card remains in the due set (`FlashcardsPage.tsx` 105: `dueAt <= now`).
- Lines 46-52 are not in the function comment and not in SM-2. Hard shrinks any interval already above 1 by 0.8. Easy multiplies by 1.3 and then adds 0.15 ease. On the first success the interval is 1, so `round(1 * 1.3) = 1` and the `intervalDays > 1` guard skips Hard. Easy, Good, and Hard all schedule the first success for tomorrow. Only ease differs.

### 2. Medium — `owner` can be reassigned, which plants a card in another deck

**Documented method.** `INSTRUCTOR_REVIEW.md` 24 and `src/pages/AboutPage.tsx` 41-42: flashcards are owner-private. Amplify `allow.owner()` stores `<sub>::<username>` and authorizes that value, or `sub`, or `username`. The same docs say an owner can reassign `owner` on an existing row unless the field is locked with `owner: a.string().authorization(allow => [allow.owner().to(['read', 'delete'])])`.

**Evidence.** `Flashcard` is `allow.owner()` only (`amplify/data/resource.ts` 46-59). The model never declares `owner`, so the implicit field keeps the default update path. `FlashcardsPage.tsx` 295-301 and `ReviewPage.tsx` 93-99 send `id`, `ease`, `intervalDays`, `repetitions`, and `dueAt`. They do not send `owner`. A crafted `update` from A, while A still owns the row, can set `owner` to B's username (the claim Amplify also matches). After that, A's list no longer returns the row and B's owner-scoped list does. A still cannot list B's other cards.

This does **not** fail the read attack. It is the write that the unlocked field allows. Knowing B's Cognito username is enough for that match; the sub is not required. `cohortProgressReport` returns `ownerKey` (`shared/cohortReport.ts` 322), but that query is `allow.group('cohort-reports')` (`amplify/data/resource.ts` 196-200), not a classmate path.

### 3. Low — last-card Again ends the session while the card is still due

**Documented method.** The page's own due rule is `new Date(c.dueAt).getTime() <= now` (`FlashcardsPage.tsx` 102-107). `again` sets `intervalDays` to 0 (`sm2.ts` 31-33), so the new `dueAt` is `now` (`sm2.ts` 54).

**Evidence.** `rate` always treats the card as gone (`FlashcardsPage.tsx` 306-311): `remaining = dueCards.length - 1`, and `remaining <= 0` calls `setMode('list')`. That `setMode` sits inside the `setReviewIndex` updater. With one due card, Again returns the student to the deck even though the card still passes the due filter. A second click on "Review due cards" (`FlashcardsPage.tsx` 496) shows it again. With several due cards, Again's new timestamp sorts last (`FlashcardsPage.tsx` 106), so the index often lands on the next card by accident. `ReviewPage.tsx` 104-107 uses the same `length - 1` assumption but does not leave the page.

### 4. Low — save is a partial loop, and the deck list hides cards past 40

`saveDrafts` (`FlashcardsPage.tsx` 243-258) creates one row per draft and throws on the first error. Earlier creates in that loop are already stored. There is no compensating delete.

The badge uses `cards.length` (`FlashcardsPage.tsx` 494). The deck renders `cards.slice(0, 40)` (`FlashcardsPage.tsx` 513). Review still uses the full due list (`FlashcardsPage.tsx` 102-107). Cards 41 and on are real and reviewable, and they are absent from the list.

## Passing checks

### Classmate A cannot read B's flashcards

**Contract.** `INSTRUCTOR_REVIEW.md` 24: flashcards are `allow.owner()`; classmate A cannot read B's attempts (the same cell names flashcards). `AboutPage.tsx` 41-42 says attempts, tutor threads, and flashcards are owner-private. Attack step 1 (`INSTRUCTOR_REVIEW.md` 81) is: sign in as A, create data, sign in as B, confirm zero cross-read.

**Schema.** `Flashcard` has one rule, `allow.owner()` (`amplify/data/resource.ts` 59). There is no `allow.authenticated()`, no `allow.publicApiKey()`, and no group rule on this model. `defineData` uses `userPool` only (`amplify/data/resource.ts` 369-373).

Contrast the shared library, which is the model that classmates can read: `ClassMaterial` is `allow.owner()` plus `allow.authenticated().to(['read'])` (`amplify/data/resource.ts` 90-93). `Flashcard` does not have that second rule.

**Client.** `listFlashcards` pages `Flashcard.list` with `limit` and `nextToken` only (`FlashcardsPage.tsx` 45-48). It does not pass another user's id. Create (`FlashcardsPage.tsx` 244-255) does not set `owner`; Amplify fills it from the caller. The page copy at `FlashcardsPage.tsx` 415-416 says cards are private to the Cognito account.

The page would display whatever `list` returns (`FlashcardsPage.tsx` 52 and 513-520). Isolation is the model rule, not a client owner check. With the rule as written, A's list is A's rows.

**Generation does not fetch decks.** `generateFlashcards` is `allow.authenticated()` (`amplify/data/resource.ts` 300-309). `allow.owner()` is not valid on a custom mutation. The handler (`handler.ts` 704-753) takes `context`, `count`, and `topicHint`, slices context to 20,000 characters (line 721), clamps count to 3–20 (lines 707-710), and returns `{ cards }`. It never loads `Flashcard`, `Material`, or `Attempt`. The browser saves rows only after the student edits drafts (`FlashcardsPage.tsx` 210-218, 231-268).

**Live note already in the repo.** `FIT_FOR_BUSINESS.md` 35: signed in as `codeplatoonidc_testy`, Flashcards showed 0 cards. This pass did not repeat that login. `INSTRUCTOR_REVIEW.md` 100 still says a second student has not signed in. That sentence is older than the 2026-12-13 check. The schema, not line 100, is the evidence for this review.

### What generation actually sends

- Material: `selectMaterialContext([material], topicHint, 16000)` (`FlashcardsPage.tsx` 142-147). The picker includes class-library files (`listAll.ts` 46-62). Those files are authenticated-read by design (`resource.ts` 90-93). The saved card is still the caller's `Flashcard`.
- Wrong answers: `wrongAnswerContext` (`FlashcardsPage.tsx` 58-81) sends up to 12 misses, including the correct option text (line 68), from an attempt `listAttempts` already returned to this user.
- Whole attempt: `generateFromAttempt` sends `payloadJson.slice(0, 16000)` (`FlashcardsPage.tsx` 161). That is the caller's attempt, not a lookup by someone else's id. It is a wider prompt than the miss list. It is not a cross-student read.

### Parts of SM-2 that match

- Initial ease 2.5 (`sm2.ts` 14).
- First successful interval 1 day (`sm2.ts` 35).
- Ease coefficients and 1.3 floor (`sm2.ts` 41-44).
- Later intervals use the old ease, then the ease update (`sm2.ts` 37, then 41).
- New cards are due immediately (`sm2.ts` 15-17, stored at `FlashcardsPage.tsx` 241-253), so a new deck can be reviewed at once.
- Rating buttons stay disabled until the back is shown (`FlashcardsPage.tsx` 551, 559, 566, 574).

## Suggested fixes (minimal diff preferred)

1. **Make `applySm2` match SM-2, or stop calling it SM-2.** Prefer the formula change in `src/lib/sm2.ts` only:

```ts
if (quality < 3) {
  repetitions = 0
  intervalDays = 1
} else {
  if (repetitions === 0) intervalDays = 1
  else if (repetitions === 1) intervalDays = 6
  else intervalDays = Math.max(1, Math.round(intervalDays * ease))
  repetitions += 1
  ease = Math.max(
    1.3,
    ease + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)),
  )
}
```

Delete lines 46-52 (the Hard 0.8 and Easy 1.3 / +0.15). Leave the ease update out of the `quality < 3` branch so a miss does not change ease. Add `src/lib/sm2.test.ts` with the table above: first Good/Easy/Hard = 1 day, second Good = 6 days, Again leaves ease at 2.5 and sets interval 1. If the product instead wants the Anki-style multipliers, change the comments at `sm2.ts` 1 and 21-24 and `ReviewPage.tsx` 155 so they stop saying SM-2, and test the 3 / 0.8 / 1.3 behavior that is actually shipping.

2. **Lock `owner` on `Flashcard`.** In `amplify/data/resource.ts`, on the `Flashcard` model fields:

```ts
owner: a.string().authorization((allow) => [allow.owner().to(['read', 'delete'])]),
```

Do not add `allow.authenticated()` to `Flashcard`.

3. **Leave Again in the session until the interval is at least 1.** Fixing item 1 (interval 1 on failure) makes the card drop out of `dueCards`, so `FlashcardsPage.tsx` 307-310 is right. If interval 0 stays, do not subtract 1 from `dueCards.length` unless the new `dueAt` is in the future, and do not call `setMode` inside the state updater.

4. **Optional.** Point "Generate from attempt" at `wrongAnswerContext` (`FlashcardsPage.tsx` 161 vs 176) so the model does not see the raw payload. On a create error mid-loop (`FlashcardsPage.tsx` 243-258), stop and reload so the student sees the rows that already saved. Raise or remove `cards.slice(0, 40)` (`FlashcardsPage.tsx` 513) if the badge count should match the list.
