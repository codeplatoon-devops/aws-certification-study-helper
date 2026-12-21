# Contributing practice questions

Thank you for helping Foxtrot students prepare. Instructors will review every import.

## Steps

1. Copy [templates/contributor-template.csv](templates/contributor-template.csv).
2. Fill rows using the [SCHEMA.md](SCHEMA.md) contract. Prefer original wording or materials you are authorized to share.
3. Set `cert` to `clf` or `aif`.
4. Drop the file in `question-banks/incoming/` (or send to a TA).
5. Run locally if you can: `npm run validate:banks -- --incoming`.
6. A TA sets status after currency review. Live Practice draws DynamoDB rows with `status=valid`. The `validated/` folder holds manifests, not the student draw.

## Do not contribute

- Commercial exam-dump banks or scraped paid prep without written permission.
- Questions that assert outdated AWS product facts you have not checked against current docs.
- PII or student-identifiable content.

## License note

By contributing you confirm you have rights to share the content for Code Platoon / AICO educational use, and you understand items may be edited or retired during validation.
