# Full-exam bank Lambda Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the bank Lambda draw and grade one 65-question full practice exam, mixed by the public domain weights, while a domain drill stays capped at 15.

**Architecture:** Quota math and domain allocation live in `shared/bankReview.ts` so they can be tested without AWS. `drawValidBankQuestions` takes an optional `form`. `drill` (the default) keeps today's random sample of at most 15 valid items. `full` ignores the client count, builds the 65-question mix, and signs one draw token for those ids. `gradeBankAttempt` grades every id in that token, up to 65, and stores `form` on the attempt payload. Items with no domain fill a short domain only after tagged items run out, and the response says how many were untagged.

**Tech Stack:** TypeScript, Amplify Gen 2 data schema, the existing `bank-review` Lambda, DynamoDB on-demand, node:test.

## Global Constraints

- Account for any later sandbox deploy: `388691194728`, profile `codeplatoon`, region `us-east-1`.
- Students see only `status=valid` items. The draw payload still omits the answer key and the explanation.
- A full exam is 65 questions. CLF-C02 weights are 24, 30, 34, 12. AIF-C01 weights are 20, 24, 28, 14, 14.
- A drill stays 1 to 15 questions. Do not raise that cap.
- Grading is set equality for multi-select. One of two correct choices is wrong.
- The Lambda returns a raw percent. It does not emit a scaled 100–1000 score or the number 700.
- The live API is the foxtrot sandbox stack, not CloudFront. Tasks 1–4 are not deployed by Task 5.

---

### Task 1: Full-exam quotas

**Files:**
- Modify: `shared/domains.ts`
- Modify: `shared/domains.test.ts`
- Test: `shared/domains.test.ts`

**Interfaces:**
- Consumes: `CERT_DOMAINS` weights already in `shared/domains.ts`
- Produces: `FULL_EXAM_QUESTIONS = 65` and `fullExamQuotas(track: CertTrackId): Array<{ number: number; count: number }>`

- [ ] **Step 1: Write the failing test**

Add to `shared/domains.test.ts`:

```ts
import { fullExamQuotas, FULL_EXAM_QUESTIONS } from './domains.ts'

test('a full exam is 65 questions in the public domain weights', () => {
  assert.equal(FULL_EXAM_QUESTIONS, 65)
  const clf = fullExamQuotas('clf')
  assert.deepEqual(
    clf.map((row) => row.count),
    [16, 19, 22, 8],
  )
  assert.equal(
    clf.reduce((sum, row) => sum + row.count, 0),
    65,
  )
  const aif = fullExamQuotas('aif')
  assert.deepEqual(
    aif.map((row) => row.count),
    [13, 16, 18, 9, 9],
  )
  assert.equal(
    aif.reduce((sum, row) => sum + row.count, 0),
    65,
  )
})
```

Largest-remainder check, so the implementer can see where 16/19/22/8 comes from: 65 times each weight, divided by 100. Floors are 15, 19, 22, 7 (sum 63). The two leftover seats go to the largest remainders, 0.8 then 0.6, which are domains 4 and 1. AIF floors are 13, 15, 18, 9, 9 (sum 64). The leftover seat goes to domain 2.

- [ ] **Step 2: Run the test and confirm it fails**

Run: `node --experimental-strip-types --test shared/domains.test.ts`

Expected: FAIL because `fullExamQuotas` is not exported.

- [ ] **Step 3: Implement largest remainder**

Add to `shared/domains.ts`:

```ts
export const FULL_EXAM_QUESTIONS = 65

export function fullExamQuotas(
  track: CertTrackId,
): Array<{ number: number; count: number }> {
  const domains = domainsForTrack(track)
  const exact = domains.map((domain) => {
    const raw = (FULL_EXAM_QUESTIONS * domain.weight) / 100
    return { number: domain.number, count: Math.floor(raw), remainder: raw - Math.floor(raw) }
  })
  let left = FULL_EXAM_QUESTIONS - exact.reduce((sum, row) => sum + row.count, 0)
  const order = [...exact].sort((a, b) => b.remainder - a.remainder || a.number - b.number)
  for (const row of order) {
    if (left <= 0) break
    row.count += 1
    left -= 1
  }
  return exact.map(({ number, count }) => ({ number, count }))
}
```

- [ ] **Step 4: Re-run the test**

Run: `node --experimental-strip-types --test shared/domains.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add shared/domains.ts shared/domains.test.ts
git commit -m "$(cat <<'EOF'
Add the 65-question domain quotas for a full practice exam.

EOF
)"
```

### Task 2: Allocate a full exam from tagged and untagged items

**Files:**
- Modify: `shared/bankReview.ts`
- Modify: `shared/bankReview.test.ts`
- Test: `shared/bankReview.test.ts`

**Interfaces:**
- Consumes: `fullExamQuotas`, `sampleItems`
- Produces:

```ts
export type ExamPoolItem = { id: string; domainNumber: number | null }

export function allocateFullExam<T extends ExamPoolItem>(
  items: T[],
  quotas: Array<{ number: number; count: number }>,
  random?: () => number,
): { picked: T[]; untagged: number; counts: Array<{ number: number; count: number }> }
```

Rules:
- For each quota, take that many items whose `domainNumber` matches.
- If a domain is short, fill the rest from items whose `domainNumber` is null. Those items stay `domainNumber: null`. `counts` records tagged picks only, and each untagged fill increments `untagged`.
- Never use a tagged item from another domain to fill a short domain.
- If the untagged pool is also short, that domain's `counts` entry is whatever was actually picked. The caller treats `picked.length < 65` as an incomplete exam.
- Shuffle within a pool with the existing `sampleItems` so the random function stays injectable.

- [ ] **Step 1: Write the failing test**

```ts
test('a full exam fills each domain before using untagged items', () => {
  const items = [
    { id: 'd1-a', domainNumber: 1 },
    { id: 'd1-b', domainNumber: 1 },
    { id: 'd2-a', domainNumber: 2 },
    { id: 'u1', domainNumber: null },
    { id: 'u2', domainNumber: null },
  ]
  const result = allocateFullExam(items, [
    { number: 1, count: 2 },
    { number: 2, count: 2 },
  ], () => 0)
  assert.deepEqual(result.picked.map((item) => item.id).sort(), ['d1-a', 'd1-b', 'd2-a', 'u1'])
  assert.equal(result.untagged, 1)
  assert.equal(result.picked.find((item) => item.id === 'u1')?.domainNumber, null)
  assert.deepEqual(result.counts, [
    { number: 1, count: 2 },
    { number: 2, count: 1 },
  ])
})

test('a short bank does not borrow another domain', () => {
  const result = allocateFullExam(
    [{ id: 'd1', domainNumber: 1 }],
    [{ number: 1, count: 1 }, { number: 2, count: 2 }],
    () => 0,
  )
  assert.deepEqual(result.picked.map((item) => item.id), ['d1'])
  assert.equal(result.counts.find((row) => row.number === 2)?.count, 0)
})
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `node --experimental-strip-types --test shared/bankReview.test.ts`

Expected: FAIL because `allocateFullExam` is not exported.

- [ ] **Step 3: Implement `allocateFullExam`**

Add this next to `sampleItems` in `shared/bankReview.ts`:

```ts
export type ExamPoolItem = { id: string; domainNumber: number | null }

export function allocateFullExam<T extends ExamPoolItem>(
  items: T[],
  quotas: Array<{ number: number; count: number }>,
  random: () => number = Math.random,
): { picked: T[]; untagged: number; counts: Array<{ number: number; count: number }> } {
  const unused = [...items]
  const take = (pool: T[], need: number): T[] => {
    const chosen = sampleItems(pool, need, random)
    for (const item of chosen) {
      const index = unused.indexOf(item)
      if (index >= 0) unused.splice(index, 1)
    }
    return chosen
  }
  const picked: T[] = []
  const counts: Array<{ number: number; count: number }> = []
  let untagged = 0
  for (const quota of quotas) {
    const tagged = unused.filter((item) => item.domainNumber === quota.number)
    const fromTagged = take(tagged, quota.count)
    const short = quota.count - fromTagged.length
    const fromUntagged = short > 0
      ? take(unused.filter((item) => item.domainNumber == null), short)
      : []
    untagged += fromUntagged.length
    picked.push(...fromTagged, ...fromUntagged)
    counts.push({ number: quota.number, count: fromTagged.length })
  }
  return { picked, untagged, counts }
}
```

- [ ] **Step 4: Re-run the test**

Run: `node --experimental-strip-types --test shared/bankReview.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add shared/bankReview.ts shared/bankReview.test.ts
git commit -m "$(cat <<'EOF'
Allocate a full exam by domain before using untagged items.

EOF
)"
```

### Task 3: Draw a full exam or a 15-question drill

**Files:**
- Modify: `amplify/data/resource.ts` (`drawValidBankQuestions` arguments)
- Modify: `shared/bankReview.ts` (`StoredBankItem`, `toStudentBankQuestion`)
- Modify: `amplify/functions/bank-review/handler.ts` (`toStored`, `drawValidBankQuestions`)
- Test: `shared/bankReview.test.ts` for the student payload shape

**Interfaces:**
- Consumes: `allocateFullExam`, `fullExamQuotas`, `FULL_EXAM_QUESTIONS`
- Produces: draw response

```ts
{
  cert: 'clf' | 'aif'
  form: 'drill' | 'full'
  available: number
  complete: boolean
  untagged: number
  counts: Array<{ number: number; count: number }>
  questions: Array<{
    id: string
    type: 'multi_select' | 'multiple_choice'
    stem: string
    options: string[]
    tags: string[]
    domainNumber: number | null
  }>
  drawToken: string
}
```

`complete` is true only when `form === 'full'` and `questions.length === 65`, or when `form === 'drill'` and at least one question was returned.

- [ ] **Step 1: Extend the stored item and the student payload**

`BankItem` has no domain attribute today. Add an optional integer so a later backfill can tag rows without a new table:

```ts
domainNumber: a.integer(),
```

on the `BankItem` model in `amplify/data/resource.ts`.

In `toStored`, read `domainNumber` only when it is an integer from 1 through 5. Otherwise store `null`. Add `domainNumber: number | null` to `StoredBankItem`. `toStudentBankQuestion` copies that number onto the student question and still omits `correctIndexes` and `explanations`.

Add a test that a student question includes `domainNumber` and does not include `correctIndexes`.

- [ ] **Step 2: Add the GraphQL argument**

```ts
drawValidBankQuestions: a
  .query()
  .arguments({
    cert: a.string().required(),
    count: a.integer().required(),
    form: a.string(),
  })
```

Missing or unknown `form` means `drill`. Only the exact string `full` means a full exam.

- [ ] **Step 3: Branch the draw**

Replace the count line in `drawValidBankQuestions`:

```ts
const form = args.form === 'full' ? 'full' : 'drill'
const valid = await queryByStatus(cert, 'valid', 2000)
let picked: StoredBankItem[]
let untagged = 0
let counts: Array<{ number: number; count: number }> = []
if (form === 'full') {
  const quotas = fullExamQuotas(cert)
  const allocated = allocateFullExam(
    valid.map((item) => ({ ...item, domainNumber: item.domainNumber })),
    quotas,
  )
  picked = allocated.picked
  untagged = allocated.untagged
  counts = allocated.counts
} else {
  const count = Math.min(15, Math.max(1, Number(args.count) || 5))
  picked = sampleItems(valid, count)
}
```

Sign the token with `picked` ids only. `signDrawToken` already refuses an empty id list by producing a token that `verifyDrawToken` rejects. If `picked` is empty, skip signing and return `drawToken: ''` so the client keeps today's "no validated questions" path. If `form === 'full'` and `picked.length > 65`, that is a bug in `allocateFullExam`. Slice to 65 before signing anyway.

`complete` is `form === 'drill' ? picked.length > 0 : picked.length === 65`.

- [ ] **Step 4: Run the bank tests**

Run: `node --experimental-strip-types --test shared/bankReview.test.ts shared/domains.test.ts`

Expected: PASS. The handler branch itself is not unit-tested here because it calls DynamoDB. The allocation rules it calls are covered in Task 2.

- [ ] **Step 5: Commit**

```bash
git add amplify/data/resource.ts shared/bankReview.ts shared/bankReview.test.ts amplify/functions/bank-review/handler.ts
git commit -m "$(cat <<'EOF'
Draw a 65-question full exam without raising the drill cap.

EOF
)"
```

### Task 4: Grade all 65 and mark the attempt as a full exam

**Files:**
- Modify: `amplify/functions/bank-review/handler.ts` (`gradeBankAttempt`, `saveBankAttempt`)
- Modify: `shared/bankReview.ts` (`verifyDrawToken`)

**Interfaces:**
- Consumes: the draw token from Task 3
- Produces: `payloadJson.form` of `'drill'` or `'full'`, and a grade of every id in the token up to 65

- [ ] **Step 1: Cap the token at 65**

In `verifyDrawToken`, after the empty-id check:

```ts
if (claims.ids.length > 65) {
  return { ok: false, reason: 'draw token has too many questions' }
}
```

Add a test that signs 66 ids and expects `ok: false` with that reason. Signing 65 ids still verifies.

- [ ] **Step 2: Grade every id on the token**

Replace `parsed.slice(0, 15)` with `parsed.slice(0, ticket.ids.length)`. The token is already capped at 65, and ids outside the token are ignored by the `allowed` set. A drill token of 15 still cannot grade a 65-answer payload.

Keep the per-answer `slice(0, 2000)` limit.

- [ ] **Step 3: Store the form**

`saveBankAttempt` currently skips the write when `scope` is empty. For `form === 'full'`, when scope is empty, set scope to `CLF-C02 full practice exam` or `AIF-C01 full practice exam` from the first question id prefix (`aif:` vs anything else). Drill attempts with an empty scope still skip the write.

Add `form` to the `payloadJson` object next to `retrieval: 'bank'`:

```ts
form: input.form,
```

Pass `form` from `gradeBankAttempt`. The client does not get to choose it. Derive it from the token length: `ticket.ids.length === 65` is `full`, otherwise `drill`. A short bank that drew 40 items is stored as `drill` so it cannot count toward the later 10-exam readiness rule. The draw response's `complete: false` is what tells the client not to treat that sitting as a full exam.

Also copy `domainNumber` from the client `questionsJson` onto each saved question when it is an integer from 1 through 5. That is the field the later weak-area view will read. Do not trust a client `correctIndexes` value. Keep building `correctIndexes` from `indexesForAnswerTexts`.

- [ ] **Step 4: Run the tests**

Run: `node --experimental-strip-types --test shared/bankReview.test.ts shared/domains.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add shared/bankReview.ts shared/bankReview.test.ts amplify/functions/bank-review/handler.ts
git commit -m "$(cat <<'EOF'
Grade a 65-question draw and store it as a full practice exam.

EOF
)"
```

### Task 5: Sandbox deploy of the current backend

Tasks 1–4 are not implemented. This deploy does not add the 65-question form.

The live API is `amplify-awscertificationstudyhelper-foxtrot-sandbox-1b01be6813` (`UPDATE_COMPLETE` at 2026-12-13 00:46 UTC). The accidental stack `amplify-awscertificationstudyhelper-stephenmckitrick-sandbox-92ac7c246c` was deleted the same day. CloudFront is the static site only.

When the user asks to deploy the function, use account `388691194728`:

```bash
export AWS_PROFILE=codeplatoon
export AWS_REGION=us-east-1
aws sts get-caller-identity
npx ampx sandbox --once --identifier foxtrot
```

Confirm the stack is `UPDATE_COMPLETE` and the function still has `Project=aws-cert-study` and `Cohort=foxtrot`. A process exit code of 0 is not enough if the log says `CREATE_FAILED` or `ROLLBACK_COMPLETE`.

Until that deploy, the hosted site keeps the 15-question draw. The frontend full-exam button is a separate plan and should not call `form: 'full'` before this function is updated.
