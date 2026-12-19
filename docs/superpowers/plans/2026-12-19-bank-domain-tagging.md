# Bank Domain Tagging Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tag each valid bank question with its exam domain, then make the instructor cohort report score weakness from those question domains.

**Architecture:** Pure classifier functions decide whether a Bedrock result may be written. A local staff script tags valid `BankItem` rows. The cohort Lambda looks up current bank `domainNumber` values by saved question id and scores accuracy per question. Attempt scope is ignored for domain math. Question stems never enter the public report.

**Tech Stack:** TypeScript, node:test, Bedrock Invoke/Converse through IAM, DynamoDB `BankItem`, Amplify Gen 2 cohort Lambda.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-12-19-bank-domain-tagging-design.md`
- Account for any later AWS write: `388691194728`, profile `codeplatoon`, region `us-east-1`
- Default tagging model: `amazon.nova-pro-v1:0` via `DOMAIN_TAG_MODEL`
- Write `domainNumber` only when `confidence` is exactly `high` and `findDomain(cert, domainNumber)` succeeds
- Leave unsure, invalid, or failed items untagged and drawable
- Tag `status=valid` items only
- Cohort Lambda bank access is read-only
- Do not filter Practice draws or add a Validate bank domain editor in this pass
- Do not deploy sandbox, hosting, IAM, or run the live tagging job until the user asks after review
- Question text, options, and keys stay off the cohort report payload
- Existing `projectAttemptRow` must keep dropping stems. Store only `{ id, correct }` extracted from the payload

---

### Task 1: Domain classifier

**Files:**
- Create: `shared/bankDomainTag.ts`
- Create: `shared/bankDomainTag.test.ts`
- Modify: `package.json` (`test` script)
- Test: `shared/bankDomainTag.test.ts`

**Interfaces:**
- Consumes: `findDomain`, `CERT_DOMAINS`, `CertTrackId` from `shared/domains.ts`
- Produces:
  - `resolveDomainTagModel(env?: NodeJS.ProcessEnv): string`
  - `buildDomainTagPrompt(input: DomainTagPromptInput): { system: string; user: string }`
  - `parseDomainTagVerdict(text: string): DomainTagVerdict`
  - `writableDomainNumber(cert: CertTrackId, verdict: DomainTagVerdict): number | null`

```ts
export type DomainTagPromptInput = {
  cert: CertTrackId
  stem: string
  options: string[]
  tags: string[]
  explanation?: string
}

export type DomainTagVerdict = {
  domainNumber: number | null
  confidence: 'high' | 'medium' | 'low' | ''
  reason: string
}
```

- [ ] **Step 1: Write the failing tests**

Create `shared/bankDomainTag.test.ts`:

```ts
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  buildDomainTagPrompt,
  parseDomainTagVerdict,
  resolveDomainTagModel,
  writableDomainNumber,
} from './bankDomainTag.ts'

test('resolveDomainTagModel defaults to Nova Pro and fails closed when blank', () => {
  assert.equal(resolveDomainTagModel({}), 'amazon.nova-pro-v1:0')
  assert.equal(
    resolveDomainTagModel({ DOMAIN_TAG_MODEL: 'amazon.nova-micro-v1:0' }),
    'amazon.nova-micro-v1:0',
  )
  assert.throws(() => resolveDomainTagModel({ DOMAIN_TAG_MODEL: '  ' }), /DOMAIN_TAG_MODEL/)
})

test('prompt includes cert domains, stem, options, tags, and explanation', () => {
  const prompt = buildDomainTagPrompt({
    cert: 'clf',
    stem: 'What is the AWS shared responsibility model?',
    options: ['Customer owns everything', 'AWS and customer share duties'],
    tags: ['shared-responsibility-model'],
    explanation: 'AWS is responsible for the cloud.',
  })
  assert.match(prompt.system, /JSON only/)
  assert.match(prompt.user, /CLF-C02/)
  assert.match(prompt.user, /Security and Compliance/)
  assert.match(prompt.user, /shared responsibility model/)
  assert.match(prompt.user, /shared-responsibility-model/)
  assert.match(prompt.user, /AWS is responsible for the cloud/)
  assert.equal(prompt.user.includes('AIF-C01'), false)
})

test('high confidence plus a valid domain is writable', () => {
  const verdict = parseDomainTagVerdict(
    '{"domainNumber":2,"confidence":"high","reason":"IAM"}',
  )
  assert.equal(writableDomainNumber('clf', verdict), 2)
})

test('medium or low confidence writes nothing', () => {
  assert.equal(
    writableDomainNumber(
      'clf',
      parseDomainTagVerdict('{"domainNumber":2,"confidence":"medium","reason":"maybe"}'),
    ),
    null,
  )
  assert.equal(
    writableDomainNumber(
      'clf',
      parseDomainTagVerdict('{"domainNumber":2,"confidence":"low","reason":"guess"}'),
    ),
    null,
  )
})

test('out-of-range domain writes nothing', () => {
  assert.equal(
    writableDomainNumber(
      'clf',
      parseDomainTagVerdict('{"domainNumber":5,"confidence":"high","reason":"no"}'),
    ),
    null,
  )
  assert.equal(
    writableDomainNumber(
      'aif',
      parseDomainTagVerdict('{"domainNumber":5,"confidence":"high","reason":"ok"}'),
    ),
    5,
  )
})

test('bad JSON writes nothing', () => {
  assert.equal(writableDomainNumber('clf', parseDomainTagVerdict('not json')), null)
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --experimental-strip-types --test shared/bankDomainTag.test.ts`

Expected: FAIL because `shared/bankDomainTag.ts` does not exist.

- [ ] **Step 3: Write the classifier**

Create `shared/bankDomainTag.ts`:

```ts
import {
  CERT_DOMAINS,
  CERT_TRACKS,
  findDomain,
  type CertTrackId,
} from './domains.ts'

export type DomainTagPromptInput = {
  cert: CertTrackId
  stem: string
  options: string[]
  tags: string[]
  explanation?: string
}

export type DomainTagVerdict = {
  domainNumber: number | null
  confidence: 'high' | 'medium' | 'low' | ''
  reason: string
}

export function resolveDomainTagModel(
  env: NodeJS.ProcessEnv = process.env,
): string {
  if (!Object.prototype.hasOwnProperty.call(env, 'DOMAIN_TAG_MODEL')) {
    return 'amazon.nova-pro-v1:0'
  }
  const model = env.DOMAIN_TAG_MODEL?.trim() ?? ''
  if (!model) throw new Error('DOMAIN_TAG_MODEL is empty')
  return model
}

export function buildDomainTagPrompt(input: DomainTagPromptInput): {
  system: string
  user: string
} {
  const track = CERT_TRACKS.find((item) => item.id === input.cert)
  const domains = CERT_DOMAINS.filter((domain) => domain.track === input.cert)
    .map((domain) => `${domain.number}. ${domain.title}`)
    .join('\n')
  return {
    system: `You assign one AWS certification exam domain to a practice question.
Return JSON only: {"domainNumber":1,"confidence":"high"|"medium"|"low","reason":"short"}.
Use confidence high only when the stem clearly belongs to one listed domain.
Tags are hints, not proof. A missing tag is not evidence.
Do not invent a domain that is not listed.`,
    user: [
      `Cert: ${track?.code ?? input.cert}`,
      'Allowed domains:',
      domains,
      `Stem: ${input.stem}`,
      `Options: ${JSON.stringify(input.options)}`,
      `Tags: ${JSON.stringify(input.tags)}`,
      `Explanation: ${input.explanation?.trim() || '(none)'}`,
    ].join('\n'),
  }
}

export function parseDomainTagVerdict(text: string): DomainTagVerdict {
  try {
    const trimmed = text.trim()
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
    const body = fenced?.[1]?.trim() ?? trimmed
    const start = body.indexOf('{')
    const end = body.lastIndexOf('}')
    if (start < 0 || end <= start) {
      return { domainNumber: null, confidence: '', reason: '' }
    }
    const parsed = JSON.parse(body.slice(start, end + 1)) as Record<string, unknown>
    const number = Number(parsed.domainNumber)
    const confidenceRaw = String(parsed.confidence ?? '').trim().toLowerCase()
    const confidence =
      confidenceRaw === 'high' || confidenceRaw === 'medium' || confidenceRaw === 'low'
        ? confidenceRaw
        : ''
    return {
      domainNumber: Number.isInteger(number) ? number : null,
      confidence,
      reason: typeof parsed.reason === 'string' ? parsed.reason : '',
    }
  } catch {
    return { domainNumber: null, confidence: '', reason: '' }
  }
}

export function writableDomainNumber(
  cert: CertTrackId,
  verdict: DomainTagVerdict,
): number | null {
  if (verdict.confidence !== 'high' || verdict.domainNumber == null) return null
  return findDomain(cert, verdict.domainNumber)?.number ?? null
}
```

- [ ] **Step 4: Add the test file to `package.json` and run it**

Insert `shared/bankDomainTag.test.ts` into the `test` script next to `shared/bankFlashcards.test.ts`.

Run: `node --experimental-strip-types --test shared/bankDomainTag.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add shared/bankDomainTag.ts shared/bankDomainTag.test.ts package.json
git commit -m "$(cat <<'EOF'
Add a high-confidence bank domain classifier.

EOF
)"
```

---

### Task 2: Tagging job helpers and script

**Files:**
- Modify: `shared/bankDomainTag.ts`
- Modify: `shared/bankDomainTag.test.ts`
- Create: `scripts/tag-bank-domains.ts`
- Modify: `package.json`
- Modify: `.env.example`

**Interfaces:**
- Consumes: Task 1 classifier functions
- Produces:
  - `alreadyTagged(cert: CertTrackId, domainNumber: unknown): boolean`
  - `tagDecision(input: { cert: CertTrackId; currentDomain: unknown; verdict: DomainTagVerdict; dryRun: boolean }): { action: 'skip' | 'write' | 'leave'; domainNumber: number | null }`
  - `scripts/tag-bank-domains.ts` CLI with `--dry-run`

- [ ] **Step 1: Write the failing helper tests**

Add to `shared/bankDomainTag.test.ts`:

```ts
import { alreadyTagged, tagDecision } from './bankDomainTag.ts'

test('already tagged rows are skipped', () => {
  assert.equal(alreadyTagged('clf', 2), true)
  assert.equal(alreadyTagged('clf', 5), false)
  assert.equal(alreadyTagged('clf', null), false)
  const decision = tagDecision({
    cert: 'clf',
    currentDomain: 2,
    verdict: { domainNumber: 3, confidence: 'high', reason: 'new' },
    dryRun: false,
  })
  assert.deepEqual(decision, { action: 'skip', domainNumber: 2 })
})

test('dry-run does not write a high-confidence domain', () => {
  const decision = tagDecision({
    cert: 'clf',
    currentDomain: null,
    verdict: { domainNumber: 4, confidence: 'high', reason: 'billing' },
    dryRun: true,
  })
  assert.deepEqual(decision, { action: 'leave', domainNumber: 4 })
})

test('live high-confidence result writes', () => {
  const decision = tagDecision({
    cert: 'aif',
    currentDomain: null,
    verdict: { domainNumber: 4, confidence: 'high', reason: 'bias' },
    dryRun: false,
  })
  assert.deepEqual(decision, { action: 'write', domainNumber: 4 })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --experimental-strip-types --test shared/bankDomainTag.test.ts`

Expected: FAIL because `alreadyTagged` and `tagDecision` are not exported.

- [ ] **Step 3: Implement the helpers**

Add to `shared/bankDomainTag.ts`:

```ts
export function alreadyTagged(cert: CertTrackId, domainNumber: unknown): boolean {
  const value = typeof domainNumber === 'number' ? domainNumber : Number(domainNumber)
  return Number.isInteger(value) && findDomain(cert, value) != null
}

export function tagDecision(input: {
  cert: CertTrackId
  currentDomain: unknown
  verdict: DomainTagVerdict
  dryRun: boolean
}): { action: 'skip' | 'write' | 'leave'; domainNumber: number | null } {
  if (alreadyTagged(input.cert, input.currentDomain)) {
    return { action: 'skip', domainNumber: Number(input.currentDomain) }
  }
  const next = writableDomainNumber(input.cert, input.verdict)
  if (next == null) return { action: 'leave', domainNumber: null }
  if (input.dryRun) return { action: 'leave', domainNumber: next }
  return { action: 'write', domainNumber: next }
}
```

- [ ] **Step 4: Run helper tests**

Run: `node --experimental-strip-types --test shared/bankDomainTag.test.ts`

Expected: PASS

- [ ] **Step 5: Write the staff script**

Create `scripts/tag-bank-domains.ts`:

```ts
/**
 * Tag valid BankItem rows with a high-confidence exam domain.
 *
 *   BANK_ITEM_TABLE_NAME=BankItem-... npm run tag:domains -- --dry-run
 *   BANK_ITEM_TABLE_NAME=BankItem-... npm run tag:domains
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import {
  DynamoDBDocumentClient,
  ScanCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb'
import {
  buildDomainTagPrompt,
  parseDomainTagVerdict,
  resolveDomainTagModel,
  tagDecision,
  type DomainTagVerdict,
} from '../shared/bankDomainTag.ts'
import type { CertTrackId } from '../shared/domains.ts'

const dryRun = process.argv.includes('--dry-run')
process.env.AWS_PROFILE ||= 'codeplatoon'
process.env.AWS_REGION ||= 'us-east-1'

const account = execFileSync(
  'aws',
  ['sts', 'get-caller-identity', '--profile', 'codeplatoon', '--query', 'Account', '--output', 'text'],
  { encoding: 'utf8' },
).trim()
if (account !== '388691194728') {
  throw new Error(`Refusing to tag domains in account ${account}`)
}

const table = process.env.BANK_ITEM_TABLE_NAME?.trim()
if (!table) throw new Error('Set BANK_ITEM_TABLE_NAME')

const client = DynamoDBDocumentClient.from(new DynamoDBClient({ region: 'us-east-1' }))

type BankRow = {
  id: string
  cert: CertTrackId
  stem: string
  options: string[]
  tags: string[]
  explanation: string
  domainNumber: number | null
}

function parseJsonArray(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.map((item) => String(item)) : []
  } catch {
    return []
  }
}

async function scanValid(): Promise<BankRow[]> {
  const rows: BankRow[] = []
  let startKey: Record<string, unknown> | undefined
  do {
    const page = await client.send(
      new ScanCommand({
        TableName: table,
        ProjectionExpression:
          'id, cert, stem, optionsJson, tagsJson, explanationsJson, domainNumber, #st',
        ExpressionAttributeNames: { '#st': 'status' },
        ExclusiveStartKey: startKey,
      }),
    )
    for (const item of page.Items ?? []) {
      if (item.status !== 'valid') continue
      const cert = item.cert === 'aif' ? 'aif' : item.cert === 'clf' ? 'clf' : null
      const id = typeof item.id === 'string' ? item.id.trim() : ''
      if (!cert || !id) continue
      const explanations = parseJsonArray(item.explanationsJson)
      rows.push({
        id,
        cert,
        stem: typeof item.stem === 'string' ? item.stem : '',
        options: parseJsonArray(item.optionsJson),
        tags: parseJsonArray(item.tagsJson),
        explanation: explanations[0] ?? '',
        domainNumber:
          typeof item.domainNumber === 'number' ? item.domainNumber : null,
      })
    }
    startKey = page.LastEvaluatedKey
  } while (startKey)
  return rows
}

async function classify(row: BankRow): Promise<DomainTagVerdict> {
  const prompt = buildDomainTagPrompt(row)
  const { ConverseCommand, BedrockRuntimeClient } = await import(
    '@aws-sdk/client-bedrock-runtime'
  )
  const bedrock = new BedrockRuntimeClient({ region: 'us-east-1' })
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20000)
  try {
    const result = await bedrock.send(
      new ConverseCommand({
        modelId: resolveDomainTagModel(),
        system: [{ text: prompt.system }],
        messages: [{ role: 'user', content: [{ text: prompt.user }] }],
        inferenceConfig: { maxTokens: 256 },
      }),
      { abortSignal: controller.signal },
    )
    const text = result.output?.message?.content?.[0]?.text ?? ''
    return parseDomainTagVerdict(text)
  } finally {
    clearTimeout(timer)
  }
}

function pickSpread(
  rows: Array<{ id: string; cert: CertTrackId; domainNumber: number | null; stem: string }>,
  cert: CertTrackId,
  limit: number,
) {
  const tagged = rows.filter((row) => row.cert === cert && row.domainNumber != null)
  const byDomain = new Map<number, typeof tagged>()
  for (const row of tagged) {
    const list = byDomain.get(row.domainNumber!) ?? []
    list.push(row)
    byDomain.set(row.domainNumber!, list)
  }
  const picked: typeof tagged = []
  while (picked.length < limit) {
    let added = false
    for (const list of byDomain.values()) {
      const next = list.shift()
      if (!next) continue
      picked.push(next)
      added = true
      if (picked.length === limit) break
    }
    if (!added) break
  }
  return picked
}

const rows = await scanValid()
let skipped = 0
let written = 0
let leftEmpty = 0
let failed = 0
const taggedNow: Array<{
  id: string
  cert: CertTrackId
  domainNumber: number | null
  stem: string
}> = []

for (const row of rows) {
  let verdict: DomainTagVerdict = { domainNumber: null, confidence: '', reason: '' }
  try {
    if (row.domainNumber == null) verdict = await classify(row)
  } catch {
    failed += 1
    leftEmpty += 1
    taggedNow.push({ ...row, domainNumber: null })
    continue
  }
  const decision = tagDecision({
    cert: row.cert,
    currentDomain: row.domainNumber,
    verdict,
    dryRun,
  })
  if (decision.action === 'skip') {
    skipped += 1
    taggedNow.push({ ...row, domainNumber: decision.domainNumber })
    continue
  }
  if (decision.action === 'write' && decision.domainNumber != null) {
    await client.send(
      new UpdateCommand({
        TableName: table,
        Key: { id: row.id },
        UpdateExpression: 'SET domainNumber = :domain, updatedAt = :updatedAt',
        ExpressionAttributeValues: {
          ':domain': decision.domainNumber,
          ':updatedAt': new Date().toISOString(),
        },
      }),
    )
    written += 1
    taggedNow.push({ ...row, domainNumber: decision.domainNumber })
    continue
  }
  leftEmpty += 1
  taggedNow.push({
    ...row,
    domainNumber: decision.domainNumber,
  })
}

console.log(
  JSON.stringify({
    scanned: rows.length,
    skipped,
    written,
    leftEmpty,
    failed,
    dryRun,
  }),
)

if (!dryRun) {
  const sample = [
    ...pickSpread(taggedNow, 'clf', 20),
    ...pickSpread(taggedNow, 'aif', 10),
    ...taggedNow.filter((row) => row.domainNumber == null),
  ].map((row) => ({
    id: row.id,
    cert: row.cert,
    domainNumber: row.domainNumber,
    stemExcerpt: row.stem.slice(0, 80),
  }))
  fs.writeFileSync('/tmp/bank-domain-spot-check.json', JSON.stringify(sample, null, 2))
}
```

Add to `package.json`:

```json
"tag:domains": "node --experimental-strip-types scripts/tag-bank-domains.ts"
```

Add to `.env.example`:

```bash
# Local bank domain tagging job only. Not a VITE_ variable.
DOMAIN_TAG_MODEL=amazon.nova-pro-v1:0
```

- [ ] **Step 6: Typecheck the script without calling AWS**

Run: `npx tsc -b --pretty false`

Expected: PASS. Do not run `npm run tag:domains` in this task.

- [ ] **Step 7: Commit**

```bash
git add shared/bankDomainTag.ts shared/bankDomainTag.test.ts scripts/tag-bank-domains.ts package.json .env.example
git commit -m "$(cat <<'EOF'
Add a resumable staff job that tags valid bank domains.

EOF
)"
```

---

### Task 3: Per-question cohort domain scoring

**Files:**
- Modify: `shared/readiness.ts`
- Modify: `shared/readiness.test.ts`
- Modify: `shared/cohortReport.ts`
- Modify: `shared/cohortReport.test.ts`

**Interfaces:**
- Consumes: `certTrackForAttempt`, `isObjectiveCorrect`
- Produces:
  - `scoredQuestionResults(payloadJson: string | null): Array<{ id: string; correct: boolean }>`
  - `AttemptFact.questionResults: Array<{ id: string; correct: boolean }>`
  - `BankDomainTag = { id: string; cert: string; domainNumber: number | null }`
  - `buildCohortReport(attempts, profiles, now?, directoryNames?, bankTags?)`

Privacy rule: `projectAttemptRow` still drops `payloadJson` and stems. It stores only `questionResults`.

- [ ] **Step 1: Write the failing readiness helper test**

Add to `shared/readiness.test.ts`:

```ts
import { scoredQuestionResults } from './readiness.ts'

test('scoredQuestionResults keeps ids and correctness without stems', () => {
  const payload = JSON.stringify({
    questionSource: 'bank',
    answers: { 'clf:a.csv:1': 'Amazon S3' },
    questions: [
      {
        id: 'clf:a.csv:1',
        stem: 'SECRET_STEM',
        options: ['Amazon S3', 'Amazon EC2'],
        correctIndex: 0,
        correct: true,
      },
    ],
  })
  assert.deepEqual(scoredQuestionResults(payload), [
    { id: 'clf:a.csv:1', correct: true },
  ])
  assert.equal(JSON.stringify(scoredQuestionResults(payload)).includes('SECRET_STEM'), false)
})
```

- [ ] **Step 2: Run the readiness test and confirm it fails**

Run: `node --experimental-strip-types --test shared/readiness.test.ts`

Expected: FAIL because `scoredQuestionResults` is not exported.

- [ ] **Step 3: Export scoredQuestionResults**

Add to `shared/readiness.ts`:

```ts
export function scoredQuestionResults(
  payloadJson: string | null,
): Array<{ id: string; correct: boolean }> {
  const payload = readPayload(payloadJson)
  const answers = payload.answers ?? {}
  const rows: Array<{ id: string; correct: boolean }> = []
  for (const question of payload.questions ?? []) {
    const id = question.id?.trim() ?? ''
    if (!id) continue
    if (typeof question.correct === 'boolean') {
      rows.push({ id, correct: question.correct })
      continue
    }
    const graded = isObjectiveCorrect(answers[id] ?? '', {
      id,
      type: question.type ?? 'multiple_choice',
      options: question.options,
      correctIndex: question.correctIndex,
      correctIndexes: question.correctIndexes,
    })
    if (graded === null) continue
    rows.push({ id, correct: graded })
  }
  return rows
}
```

- [ ] **Step 4: Run the readiness test**

Run: `node --experimental-strip-types --test shared/readiness.test.ts`

Expected: PASS

- [ ] **Step 5: Write the failing cohort report tests**

Update `attempt()` in `shared/cohortReport.test.ts` so callers can pass `questionResults`. Default `questionResults` to `[]`.

Replace `test('missing topics fall back to the attempt scope')` with domain-lookup tests:

```ts
test('projectAttemptRow keeps question ids and drops stems', () => {
  const fact = projectAttemptRow({
    owner: 'owner-1',
    scorePercent: 50,
    scope: 'CLF-C02 Domain 1: Cloud Concepts',
    topicsJson: '["CLF-C02"]',
    completedAt: '2026-12-10T00:00:00.000Z',
    payloadJson: JSON.stringify({
      questionSource: 'bank',
      questions: [
        { id: 'clf:a.csv:1', stem: 'SECRET_STEM', correct: true },
        { id: 'clf:a.csv:2', stem: 'OTHER_STEM', correct: false },
      ],
    }),
  })
  assert.ok(fact)
  assert.deepEqual(fact.questionResults, [
    { id: 'clf:a.csv:1', correct: true },
    { id: 'clf:a.csv:2', correct: false },
  ])
  assert.equal(JSON.stringify(fact).includes('SECRET_STEM'), false)
  assert.equal('payloadJson' in fact, false)
})

test('mixed-domain attempts score each tagged question in its own domain', () => {
  const report = buildCohortReport(
    [
      {
        owner: 'ada',
        scorePercent: 50,
        scope: 'CLF-C02 Domain 1: Cloud Concepts (24% of scored content).',
        topicsJson: '["CLF-C02"]',
        completedAt: '2026-12-11T00:00:00.000Z',
        questionResults: [
          { id: 'clf:a.csv:1', correct: true },
          { id: 'clf:a.csv:2', correct: false },
        ],
      },
    ],
    [],
    NOW,
    {},
    [
      { id: 'clf:a.csv:1', cert: 'clf', domainNumber: 1 },
      { id: 'clf:a.csv:2', cert: 'clf', domainNumber: 4 },
    ],
  )
  const student = report.students[0]
  assert.equal(student?.weakestDomain, 'CLF-C02 · 4. Billing, Pricing, and Support')
  assert.equal(student?.domainAverages.length, 2)
  assert.equal(
    student?.domainAverages.find((row) => row.key === 'clf:1')?.avgScore,
    100,
  )
  assert.equal(
    student?.domainAverages.find((row) => row.key === 'clf:4')?.avgScore,
    0,
  )
})

test('untagged questions affect overall score only', () => {
  const report = buildCohortReport(
    [
      {
        owner: 'ada',
        scorePercent: 50,
        scope: 'CLF-C02 Domain 1: Cloud Concepts (24% of scored content).',
        topicsJson: '["CLF-C02"]',
        completedAt: '2026-12-11T00:00:00.000Z',
        questionResults: [
          { id: 'clf:a.csv:1', correct: true },
          { id: 'clf:a.csv:2', correct: false },
        ],
      },
    ],
    [],
    NOW,
    {},
    [{ id: 'clf:a.csv:1', cert: 'clf', domainNumber: 2 }],
  )
  assert.equal(report.students[0]?.avgScore, 50)
  assert.equal(report.students[0]?.weakestDomain, 'CLF-C02 · 2. Security and Compliance')
  assert.equal(report.students[0]?.domainAverages.length, 1)
})

test('full exam with tagged questions produces domain averages', () => {
  const report = buildCohortReport(
    [
      {
        owner: 'ada',
        scorePercent: 50,
        scope: 'CLF-C02 full practice exam',
        topicsJson: '["CLF-C02"]',
        completedAt: '2026-12-11T00:00:00.000Z',
        questionResults: [
          { id: 'clf:a.csv:1', correct: false },
          { id: 'clf:a.csv:2', correct: true },
        ],
      },
    ],
    [],
    NOW,
    {},
    [
      { id: 'clf:a.csv:1', cert: 'clf', domainNumber: 3 },
      { id: 'clf:a.csv:2', cert: 'clf', domainNumber: 3 },
    ],
  )
  assert.equal(
    report.students[0]?.weakestDomain,
    'CLF-C02 · 3. Cloud Technology and Services',
  )
})

test('default Domain 1 scope with mixed question domains does not mark every question as Cloud Concepts', () => {
  const report = buildCohortReport(
    [
      {
        owner: 'ada',
        scorePercent: 0,
        scope: 'CLF-C02 Domain 1: Cloud Concepts (24% of scored content).',
        topicsJson: '["CLF-C02"]',
        completedAt: '2026-12-11T00:00:00.000Z',
        questionResults: [{ id: 'clf:a.csv:9', correct: false }],
      },
    ],
    [],
    NOW,
    {},
    [{ id: 'clf:a.csv:9', cert: 'clf', domainNumber: 2 }],
  )
  assert.equal(
    report.students[0]?.weakestDomain,
    'CLF-C02 · 2. Security and Compliance',
  )
  assert.equal(
    report.domainAverages.some((row) => row.label.includes('Cloud Concepts')),
    false,
  )
})
```

Keep `test('report objects only expose aggregate fields')` and add:

```ts
assert.equal(encoded.includes('SECRET_STEM'), false)
assert.equal(encoded.includes('questionResults'), false)
```

- [ ] **Step 6: Run cohort tests and confirm they fail**

Run: `node --experimental-strip-types --test shared/cohortReport.test.ts`

Expected: FAIL because `questionResults` and bank tags are not used.

- [ ] **Step 7: Implement per-question scoring**

In `shared/cohortReport.ts`:

1. Add `questionResults: Array<{ id: string; correct: boolean }>` to `AttemptFact`.
2. In `projectAttemptRow`, set `questionResults: scoredQuestionResults(typeof row.payloadJson === 'string' ? row.payloadJson : null)`.
3. Stop using `domainFromScope`, `parseTopics`, and `domainFromTopic` for report math. Those helpers can remain unused or be deleted if nothing else in the file needs them.
4. Change `buildCohortReport` to accept `bankTags: BankDomainTag[] = []`.
5. Build `Map<string, BankDomainTag>` by id.
6. Replace `addDomainScore` so it walks `attempt.questionResults`. For each result, look up the bank tag. Count the question only when the tag exists, `findDomain(cert, domainNumber)` works, and the cert matches `certTrackForAttempt(attempt)`.
7. Domain `avgScore` is `round1((correct / total) * 100)`. Domain `attempts` becomes the tagged question count.
8. Keep `weakestDomain` tie-break: lower accuracy, then more questions, then label.
9. If no tagged questions, `weakestDomain` stays null.

Update existing tests that construct `AttemptFact` so they include `questionResults: []` or use the updated helper.

- [ ] **Step 8: Run cohort and readiness tests**

Run: `node --experimental-strip-types --test shared/cohortReport.test.ts shared/readiness.test.ts`

Expected: PASS

- [ ] **Step 9: Commit**

```bash
git add shared/readiness.ts shared/readiness.test.ts shared/cohortReport.ts shared/cohortReport.test.ts
git commit -m "$(cat <<'EOF'
Score cohort domains from tagged bank questions.

EOF
)"
```

---

### Task 4: Cohort Lambda bank read and IAM

**Files:**
- Modify: `amplify/functions/cohort-progress/handler.ts`
- Modify: `amplify/backend.ts`
- Modify: `amplify/alignmentP1.test.ts`

**Interfaces:**
- Consumes: `buildCohortReport(..., bankTags)`
- Produces: handler scan of `BANK_ITEM_TABLE_NAME` projecting `id, cert, domainNumber`; `grantReadData` on the cohort role

- [ ] **Step 1: Write the failing wiring tests**

Add to `amplify/alignmentP1.test.ts`:

```ts
test('cohort Lambda can read bank domain tags and cannot write the bank', () => {
  const backend = read('backend.ts')
  const handler = read('functions/cohort-progress/handler.ts')
  assert.match(backend, /BANK_ITEM_TABLE_NAME/)
  assert.match(backend, /bankTable\.grantReadData\(backend\.cohortProgress\.resources\.lambda\)/)
  assert.equal(
    backend.includes('bankTable.grantReadWriteData(backend.cohortProgress.resources.lambda)'),
    false,
  )
  assert.equal(
    backend.includes('bankTable.grantWriteData(backend.cohortProgress.resources.lambda)'),
    false,
  )
  assert.match(handler, /BANK_ITEM_TABLE_NAME/)
  assert.match(handler, /domainNumber/)
})
```

- [ ] **Step 2: Run the wiring test and confirm it fails**

Run: `node --experimental-strip-types --test amplify/alignmentP1.test.ts`

Expected: FAIL because the cohort Lambda does not read `BankItem`.

- [ ] **Step 3: Scan bank tags in the handler**

In `amplify/functions/cohort-progress/handler.ts`, add:

```ts
async function scanBankDomainTags(): Promise<
  Array<{ id: string; cert: string; domainNumber: number | null }>
> {
  const items: Array<{ id: string; cert: string; domainNumber: number | null }> = []
  let startKey: Record<string, unknown> | undefined
  do {
    const page = await client.send(
      new ScanCommand({
        TableName: tableName('BANK_ITEM_TABLE_NAME'),
        ProjectionExpression: 'id, cert, domainNumber',
        ExclusiveStartKey: startKey,
      }),
    )
    for (const item of page.Items ?? []) {
      const id = typeof item.id === 'string' ? item.id.trim() : ''
      const cert = typeof item.cert === 'string' ? item.cert.trim() : ''
      if (!id || (cert !== 'clf' && cert !== 'aif')) continue
      const raw = item.domainNumber
      const domainNumber =
        typeof raw === 'number' && Number.isInteger(raw) ? raw : null
      items.push({ id, cert, domainNumber })
    }
    startKey = page.LastEvaluatedKey
  } while (startKey)
  return items
}
```

Load it in the report path:

```ts
const [attemptRows, profileRows, directoryNames, bankTags] = await Promise.all([
  scanOfficialAttempts(),
  scanProfiles(),
  directoryNamesByUsername(),
  scanBankDomainTags(),
])
```

Pass `bankTags` into `buildCohortReport`. If the bank scan throws, let `asPublicError` fail the report. Do not fall back to scope domains.

- [ ] **Step 4: Grant read-only bank access**

In `amplify/backend.ts`, after the profile table grant:

```ts
backend.cohortProgress.addEnvironment('BANK_ITEM_TABLE_NAME', bankTable.tableName)
bankTable.grantReadData(backend.cohortProgress.resources.lambda)
```

Do not call `grantWriteData` or `grantReadWriteData` for the cohort role.

- [ ] **Step 5: Generate the Autopilot command after the handler change**

Run:

```bash
uvx iam-policy-autopilot@latest generate-policies \
  "/Users/stephenmckitrick/AWS Certification Study Helper/amplify/functions/cohort-progress/handler.ts" \
  --region us-east-1 \
  --account 388691194728 \
  --service-hints dynamodb identitystore cloudwatch \
  --pretty
```

Keep Amplify `grantReadData` as the bank read path. Do not add bank write actions.

- [ ] **Step 6: Run wiring and cohort tests**

Run: `node --experimental-strip-types --test amplify/alignmentP1.test.ts shared/cohortReport.test.ts`

Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add amplify/functions/cohort-progress/handler.ts amplify/backend.ts amplify/alignmentP1.test.ts
git commit -m "$(cat <<'EOF'
Let the cohort report read bank domain tags.

EOF
)"
```

---

### Task 5: Quality gate, no deploy

**Files:**
- Modify: `docs/superpowers/specs/2026-12-19-bank-domain-tagging-design.md` status line only if implementation matches the spec

- [ ] **Step 1: Run the repo CI gate**

Run: `npm run ci`

Expected: lint warnings only, all tests pass, banks validate, build succeeds.

- [ ] **Step 2: Confirm out-of-scope files were not changed**

Run: `git diff --name-only`

Expected: no edits to `src/pages/PracticeTestPage.tsx`, `src/pages/BankReviewPage.tsx`, or flashcard draw filtering.

- [ ] **Step 3: Stop before AWS writes**

Do not run `npm run sandbox:once`, `npm run deploy:web`, or `npm run tag:domains`. Report that implementation is ready for review. Deploy and the live tagging job wait for an explicit request.

---

## Spec coverage

| Spec requirement                   | Task           |
| ---------------------------------- | -------------- |
| High-confidence Bedrock classifier | Task 1         |
| Leave unsure items untagged        | Task 1, Task 2 |
| Resumable valid-only tagging job   | Task 2         |
| Spot-check list                    | Task 2         |
| Per-question report scoring        | Task 3         |
| Old attempts look up bank tags     | Task 3, Task 4 |
| Ignore scope for domain math       | Task 3         |
| Read-only cohort bank IAM          | Task 4         |
| No deploy until asked              | Task 5         |
