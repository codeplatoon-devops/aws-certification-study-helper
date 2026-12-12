# Question bank validation gate

**Policy:** Students never see upstream or contributor items until this gate passes.

## Audit checklist (per pack)

- [ ] **Current use:** Confirm AICO curriculum / Foxtrot still references this pack (path, cohort, owner, last update).
- [ ] **Exam currency:** Spot-check against current CLF-C02 / AIF-C01 exam guides (retired services, renamed products, wrong shared-responsibility / AI service facts).
- [ ] **Item statuses:** Each item tagged `valid` | `needs_edit` | `retire` in `validated/<cert>/manifest.json`.
- [ ] **Multi-select:** Choose-N items graded with set equality (see `shared/grading.ts`).
- [ ] **Provenance:** `source_commit` / URL recorded for upstream; `contributor` for imports.
- [ ] **Automated parse:** `npm run validate:banks` exits 0 for published trees.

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
