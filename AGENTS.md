# AWS resource validation

Before creating, changing, or calling an AWS resource installed, load the matching agent skill and check the live resource in account `388691194728` (profile `codeplatoon`, region `us-east-1`). A process exit code of 0 is not success when the log shows `CREATE_FAILED` or `ROLLBACK_COMPLETE`.

The Powertools coding-agent skill is installed at `~/.agents/skills/building-lambda-functions-with-powertools-python`. Its `references/` files are the source for each Python Lambda utility. Reinstall when that library changes:

`npx skills add aws-powertools/powertools-lambda-python -g -a cursor -y --copy`

Docs: https://docs.aws.amazon.com/powertools/python/3.40.0/getting-started/coding-agent-skills/

## Which skill

| Change                                            | Open this skill first                                                                         |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Python Lambda, or any Powertools utility          | `building-lambda-functions-with-powertools-python`. Read only the reference for that utility. |
| Amplify auth, data, storage, functions, sandbox   | `aws-amplify`                                                                                 |
| Bedrock model ids, inference profiles, invoke IAM | `amazon-bedrock`                                                                              |
| IAM policies and roles                            | `aws-iam`                                                                                     |
| S3 buckets                                        | `securing-s3-buckets`                                                                         |
| DynamoDB tables                                   | `amazon-dynamodb`                                                                             |
| Terraform Identity Center or budget glue          | Terraform provider docs, then `terraform plan`                                                |

## Powertools, when that skill applies

- Read the utility reference before writing the handler.
- Lambda first: no work that assumes the process outlives the invocation.
- Import heavy libraries where they are used. Create AWS clients once, at module level.
- Do not ship `boto3` in the layer. Public API only. One idempotency store per decorated function.
- Service name, namespace, and log level come from `POWERTOOLS_*` environment variables.
- `amplify/functions/xai-study` is TypeScript. Do not apply the Python skill to it, and do not port it to Python to satisfy the skill. Use `aws-amplify` and `aws-serverless`.

## After every install

Read the resource back: stack status, physical id, ARN, and tags `Project=aws-cert-study` and `Cohort=foxtrot`. It is installed only when that read matches the skill.
