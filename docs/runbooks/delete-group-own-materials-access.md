# Delete hand-made `group-own-materials-access`

Sign-off required. These commands delete IAM inline policies in account `388691194728`. A junior prepares this note. The instructor runs the deletes.

Checked 2026-12-19 with profile `codeplatoon`, region `us-east-1`. Caller account was `388691194728`. Nothing was deleted during that read.

## Why this policy exists

On 2026-12-12 a sandbox deploy ran out of memory (`git show ddd52a6`). Someone attached inline policy `group-own-materials-access` by hand on both staff group roles. CloudFormation later deployed the managed copies:

- `studyMaterialsBucketbankreviewersOwnMaterials2B47168B` on `amplify-awscertifications-amplifyAuthbankreviewersG-bJ3GwgoHbBlq`
- `studyMaterialsBucketcohortreportsOwnMaterials4EFBEB14` on `amplify-awscertifications-amplifyAuthcohortreportsG-14TIB9J8nzrO`

CloudFormation drift does not report the hand-made policy, because CloudFormation never created it.

## Statement comparison (live read 2026-12-19)

Bucket: `amplify-awscertifications-studymaterialsbuckete077-5cfmkdpn79pe`

Identity variable: `${cognito-identity.amazonaws.com:sub}` (Cognito identity id, same value the Materials page puts in the object key).

### `bank-reviewers`

| Need | Hand-made `group-own-materials-access` | CloudFormation `...bankreviewersOwnMaterials...` |
|---|---|---|
| Own private folder read/write/delete | `private/materials/${sub}/*` Get/Put/Delete | Same |
| Read any class-library object | `class-library/*` GetObject | Same |
| Own class-library folder write | `class-library/${sub}/*` Get/Put/Delete | Same |
| List the bucket | `s3:ListBucket` on the bucket, **no** `s3:prefix` | Same unprefixed list |

The CloudFormation policy covers every staff action the hand-made policy grants. Deleting the hand-made copy does not remove a needed permission.

### `cohort-reports`

| Need | Hand-made `group-own-materials-access` | CloudFormation `...cohortreportsOwnMaterials...` |
|---|---|---|
| Own private folder read/write/delete | `private/materials/${sub}/*` Get/Put/Delete | Same |
| Read any class-library object | `class-library/*` GetObject | Same |
| Own class-library folder write | `class-library/${sub}/*` Get/Put/Delete | **Not granted** |
| List the bucket | `s3:ListBucket` on the bucket, **no** `s3:prefix` | Same unprefixed list |

The hand-made policy is broader than the code. [amplify/backend.ts](../../amplify/backend.ts) gives `cohort-reports` class-library read only. Students and report-only staff must not write the class library. The CloudFormation policy matches that rule. The hand-made policy does not.

## What this deletion does not fix

Both CloudFormation policies still allow `s3:ListBucket` with no prefix. Any Instructor or TA can still list every student's private file names until item 3 ships and a senior deploys it. Delete the hand-made policy anyway: it is unmanaged, and on `cohort-reports` it grants class-library writes the code forbids.

## Instructor steps

Confirm the account, then save both hand-made policies so the deletion can be reversed.

```bash
aws sts get-caller-identity --profile codeplatoon
# Account must be 388691194728

mkdir -p /tmp/aws-cert-study-iam-backup
aws iam get-role-policy \
  --role-name amplify-awscertifications-amplifyAuthbankreviewersG-bJ3GwgoHbBlq \
  --policy-name group-own-materials-access \
  --profile codeplatoon \
  --output json \
  > /tmp/aws-cert-study-iam-backup/bank-reviewers-group-own-materials-access.json

aws iam get-role-policy \
  --role-name amplify-awscertifications-amplifyAuthcohortreportsG-14TIB9J8nzrO \
  --policy-name group-own-materials-access \
  --profile codeplatoon \
  --output json \
  > /tmp/aws-cert-study-iam-backup/cohort-reports-group-own-materials-access.json
```

Delete only after those files exist and contain the policy document:

```bash
aws iam delete-role-policy \
  --role-name amplify-awscertifications-amplifyAuthbankreviewersG-bJ3GwgoHbBlq \
  --policy-name group-own-materials-access \
  --profile codeplatoon

aws iam delete-role-policy \
  --role-name amplify-awscertifications-amplifyAuthcohortreportsG-14TIB9J8nzrO \
  --policy-name group-own-materials-access \
  --profile codeplatoon
```

## Done when

```bash
aws iam list-role-policies \
  --role-name amplify-awscertifications-amplifyAuthbankreviewersG-bJ3GwgoHbBlq \
  --profile codeplatoon
# PolicyNames: studyMaterialsBucketbankreviewersOwnMaterials2B47168B only

aws iam list-role-policies \
  --role-name amplify-awscertifications-amplifyAuthcohortreportsG-14TIB9J8nzrO \
  --profile codeplatoon
# PolicyNames: studyMaterialsBucketcohortreportsOwnMaterials4EFBEB14 only
```

A staff user can still upload to Materials (private folder) and, if they are in `bank-reviewers`, publish to their own class-library folder.

## Reverse

If a staff upload fails after the delete, restore from the saved JSON. `put-role-policy` needs the inner `PolicyDocument`, not the full `get-role-policy` wrapper.

```bash
python3 - <<'PY'
import json, pathlib
for name in (
    "bank-reviewers-group-own-materials-access.json",
    "cohort-reports-group-own-materials-access.json",
):
    raw = json.loads(pathlib.Path("/tmp/aws-cert-study-iam-backup", name).read_text())
    out = pathlib.Path("/tmp/aws-cert-study-iam-backup", name.replace(".json", "-document.json"))
    out.write_text(json.dumps(raw["PolicyDocument"]))
    print(raw["RoleName"], out)
PY

aws iam put-role-policy \
  --role-name amplify-awscertifications-amplifyAuthbankreviewersG-bJ3GwgoHbBlq \
  --policy-name group-own-materials-access \
  --policy-document file:///tmp/aws-cert-study-iam-backup/bank-reviewers-group-own-materials-access-document.json \
  --profile codeplatoon

aws iam put-role-policy \
  --role-name amplify-awscertifications-amplifyAuthcohortreportsG-14TIB9J8nzrO \
  --policy-name group-own-materials-access \
  --policy-document file:///tmp/aws-cert-study-iam-backup/cohort-reports-group-own-materials-access-document.json \
  --profile codeplatoon
```
