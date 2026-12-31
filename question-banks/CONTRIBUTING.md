# Contributing practice questions

Thank you for helping Foxtrot students prepare. Instructors will review every import.

## Steps

1. Copy [templates/contributor-template.csv](templates/contributor-template.csv).
2. Fill rows using the [SCHEMA.md](SCHEMA.md) contract. Prefer original wording or materials you are authorized to share.
3. Set `cert` to `clf` or `aif`.
4. Drop the file in `question-banks/incoming/` (or send to a TA).
5. Run locally if you can: `npm run validate:banks -- --incoming`.
6. A TA sets status after currency review. Live Practice draws DynamoDB rows with `status=valid`. The `validated/` folder holds manifests, not the student draw.

## Instructor ingest (additive)

Reviewed packs in `question-banks/incoming/` can be upserted into DynamoDB **without** resetting upstream rows:

```bash
export AWS_PROFILE=codeplatoon
export AWS_REGION=us-east-1
export BANK_ITEM_TABLE_NAME=BankItem-...   # from Amplify outputs

# Preview counts (uses manifest.json for status when --status-from-manifest is set)
npm run ingest:banks -- --incoming --status-from-manifest --status

# Dry-run write plan
npm run ingest:banks -- --incoming --status-from-manifest --write --upsert --dry-run

# Apply (preserves review metadata on rows that stay valid)
npm run ingest:banks -- --incoming --status-from-manifest --write --upsert
```

When a CSV question's stem, options, and key are unchanged, upsert keeps any staff repair made in Validate bank, plus quarantine flags, student reports, and miss counts. If those parts of the CSV change, the new content replaces them. A reviewed row ingested before this tracking existed is skipped and listed when its stored options or key differ from the CSV. Add `--overwrite-reviewed` to replace those rows.

Upsert leaves retired questions untouched, even with `--overwrite-reviewed`. A `needs_edit` question keeps that status until its CSV stem, options, key, or explanations change. To bring either back without editing the CSV, mark it valid in Validate bank.

Currency repairs can set optional column `bank_id` (for example `aif:aip.csv:3`) so the existing DynamoDB id is updated. The manifest row must list `ingestFile` matching your CSV name or `--status-from-manifest` keeps the row `pending_review`. See `question-banks/validated/aif/CURRENCY_FIXES.md`.

## Do not contribute

- Commercial exam-dump banks or scraped paid prep without written permission.
- Questions that assert outdated AWS product facts you have not checked against current docs.
- PII or student-identifiable content.

## License note

By contributing you confirm you have rights to share the content for Code Platoon / AICO educational use, and you understand items may be edited or retired during validation.
