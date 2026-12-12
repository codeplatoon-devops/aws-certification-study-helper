# Question bank validation gate

**Policy:** Students never see upstream or contributor items until this gate passes.

## Audit checklist (per pack)

- [x] **Current use:** On 2026-12-12 instructors chose to ingest `ccp-questions` and `aip-questions` and validate each item in this app. Curriculum docs do not assign the CSVs by path. That does not block ingest. Unvalidated items stay `pending_review`.
- [ ] **Exam currency:** On 2026-12-12, 16 CLF rows that name a service on the official [CLF-C02 out-of-scope list](https://docs.aws.amazon.com/aws-certification/latest/cloud-practitioner-02/clf-02-out-of-scope-services.html) were set to `needs_edit` (12 AWS CodeDeploy, 3 Amazon Personalize, 1 Amazon GameLift). Amazon Personalize stays in scope for AIF-C01, so AIF rows were not flagged. The rest of both banks are still `pending_review`. Retired-product and wrong-fact review is still open.
- [ ] **Item statuses:** Each item tagged `valid` | `needs_edit` | `retire` in `validated/<cert>/manifest.json`.
- [x] **Multi-select:** Choose-N items are graded with set equality in `shared/grading.ts`. `shared/grading.test.ts` covers no partial credit. Practice treats `multi_select` answers as a set.
- [x] **Provenance:** Upstream `gitSha` `3040c5a9ea7dfd117d29f0edc34f5b691af0795c` is recorded on both manifests, with the source repo and path.
- [x] **Automated parse:** `npm run validate:banks` exits 0 for the published trees. `npm run validate:banks -- --upstream` parses all 1337 upstream rows, including the AIF question whose stem contains commas.

## Manifest shape (`validated/<cert>/manifest.json`)

```json
{
  "cert": "clf",
  "source": {
    "repo": "codeplatoon-devops/aico-instructor-resources",
    "path": "resources/ccp-questions",
    "gitSha": "PENDING_AUDIT",
    "fetchedAt": null
  },
  "validatedAt": null,
  "validator": null,
  "counts": { "valid": 0, "needs_edit": 0, "retire": 0, "pending_review": 0 },
  "items": []
}
```

Each `items[]` entry: `{ "id": "clf-1", "status": "valid", "file": "...", "question_number": 1, "notes": "" }`.

## Quarantine

- `question-banks/upstream/` may hold mirrors for audit; **not** loaded by Practice.
- `question-banks/incoming/` is contributor drop zone → `pending_review` only.
- `question-banks/validated/` is the only tree Practice bank mode reads.
