# Permanent question numbers

Every bank row has a **stable cite id** for instructors and students:

- **CLF** track: `CLF-0001`, `CLF-0002`, …
- **AIF** track: `AIF-0001`, `AIF-0002`, …

The numeric part is stored as `permanentNumber` on `BankItem` in DynamoDB and mapped from each row’s `bank_id` (`clf:sourceFile:N` / `aif:…`) in [`permanent-number-registry.json`](./permanent-number-registry.json).

## Rules

1. **Never reuse** a number after retire or delete. `nextNumber` in the registry is always one greater than the highest assigned id for that track.
2. **Immutable on publish**: upsert ingest keeps an existing row’s `permanentNumber` even when CSV content changes.
3. **Practice / Jeopardy UI** shows the label (`CLF-0042`) on each question. List position (`1.`, `2.` in a shuffled set) is not a stable id.

## Maintainer workflow

```bash
# Build or refresh the registry from validated manifests (also writes manifest permanent_number)
node --experimental-strip-types scripts/build-permanent-number-registry.ts --write-manifest

npm run validate:banks
```

New questions in `incoming/` without a registry row get the next number on **upstream or non-manifest ingest**. When `--write` passes preflight (not dry-run, table env set, upsert/reset flags), ingest saves `permanent-number-registry.json` **immediately before** the chunked DynamoDB write so partial batch failures cannot reuse cites. Commit the registry with that ingest run.

## After merging schema changes (live DynamoDB)

1. Deploy Amplify so `BankItem.permanentNumber` exists (`ampx sandbox --once` or your pipeline).
2. Upsert all rows with permanent numbers (no review reset):

```bash
export BANK_ITEM_TABLE_NAME='BankItem-…'   # from amplify_outputs or console
npm run ingest:banks -- --incoming --write --upsert --status-from-manifest
```

Or ingest validated CSVs only if that matches your normal publish path. Upsert preserves `valid` metadata and fills `permanentNumber` from the registry.