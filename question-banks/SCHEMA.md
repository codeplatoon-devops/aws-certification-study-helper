# Question bank CSV schema

Canonical columns (match [aico-instructor-resources](https://github.com/codeplatoon-devops/aico-instructor-resources/tree/main/resources)):

| Column | Required | Description |
| --- | --- | --- |
| `question_number` | yes | Integer id within the file (row order in that CSV) |
| `permanent_number` | no | Immutable cite number within the cert track; must match `permanent-number-registry.json` when set |
| `question` | yes | Stem text (may note “Choose TWO”) |
| `correct_choices` | yes | JSON array of correct option strings |
| `incorrect_choices` | yes | JSON array of distractors |
| `metadata` | yes | JSON object (at least `{}`); often `{ "source": "pe-01" }` |
| `explanations` | yes | JSON array (may be `[]`) |
| `tags` | yes | JSON array of topic tags (may be `[]`) |

## Optional contributor columns

| Column | Description |
| --- | --- |
| `cert` | `clf` or `aif` (required for `incoming/` if not implied by folder) |
| `domain` | Exam domain label (e.g. `AIF Domain 1`) |
| `contributor` | Name or handle |
| `license_note` | Permission note for original content |

## Rules enforced by `npm run validate:banks`

1. Header must include the seven canonical columns.
2. `question` non-empty after trim.
3. `correct_choices` parses to a non-empty string array.
4. `incorrect_choices` parses to a string array (may be empty only if ≥1 correct and total options ≥2).
5. Combined unique options ≥ 2.
6. No duplicate option text (normalized).
7. Multi-select when `correct_choices.length > 1`. A stem that says “Choose TWO” or “Choose THREE” must have that many correct choices, or the row is rejected.
8. Rows in `validated/` student packs must have `status=valid` in the companion manifest—not the CSV alone.

## Status lifecycle

```text
incoming/  → pending_review → (TA edit) → valid | needs_edit | retire
upstream/  → quarantined until audit → copied into validated/ with manifest
```

Only **`valid`** items are drawable in Practice bank mode.
