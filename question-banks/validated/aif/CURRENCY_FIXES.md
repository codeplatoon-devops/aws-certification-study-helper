# AIF-C01 currency patches (2026-12)

Upstream `aip.csv` rows flagged `needs_edit` in `manifest.json`. Ingest replacements from
`question-banks/incoming/aif-currency-patches-2026.csv` using `bank_id` so the existing DynamoDB id is preserved.

| bank_id | Issue | Fix |
| --- | --- | --- |
| `aif:aip.csv:3` | Names Amazon SageMaker without AI suffix | Use **Amazon SageMaker AI** in stem and options |
| `aif:aip.csv:9` | Same | SageMaker AI |
| `aif:aip.csv:15` | Same | SageMaker AI |
| `aif:aip.csv:21` | Same | SageMaker AI |
| `aif:aip.csv:46` | Same | SageMaker AI |
| `aif:aip.csv:181` | Same | SageMaker AI |
| `aif:aip.csv:187` | Same | SageMaker AI |
| `aif:aip.csv:128` | **Amazon CloudWatch Events** | **Amazon EventBridge** |
| `aif:aip.csv:145` | **AWS Data Pipeline** (maintenance) | **AWS Glue** / event-driven orchestration |
| `aif:aip.csv:99` | **AWS Personal Health Dashboard** | **AWS Health** |

After ingest, set manifest status to `valid` for these ids and re-run `npm run validate:banks`.