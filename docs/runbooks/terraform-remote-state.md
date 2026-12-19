# Move Terraform state to S3

Sign-off required. This moves `infra/terraform.tfstate` off one laptop. A junior prepares this note. The instructor creates the bucket and migrates.

Local Terraform is 1.17.3, so `use_lockfile = true` is available. Other projects in account `388691194728` already keep remote state.

## Bucket

Name: `aws-cert-study-foxtrot-tfstate-388691194728`

Required controls: Block Public Access all four flags, BucketOwnerEnforced, SSE-S3, versioning, HTTPS-only deny, tags `Project=aws-cert-study` and `Cohort=foxtrot`.

Instructor creates the bucket. Do not reuse another cohort's state bucket.

## Migrate

1. Confirm the account:

```bash
aws sts get-caller-identity --profile codeplatoon
# Account must be 388691194728
```

2. Copy [infra/backend.tf.example](../../infra/backend.tf.example) to `infra/backend.tf` and uncomment the block.

3. From `infra/`:

```bash
terraform init -migrate-state
terraform plan
```

`plan` must show no resource changes after a successful migrate.

4. Confirm a fresh clone can plan:

```bash
git clone <repo> /tmp/aws-cert-study-tf
cd /tmp/aws-cert-study-tf/infra
cp terraform.tfvars.example terraform.tfvars   # fill the same values
terraform init
terraform plan
```

5. After the remote plan is clean, delete local `terraform.tfstate` and `terraform.tfstate.backup`. They are gitignored.

## Done when

Remote state is the only copy, `terraform plan` from a fresh clone shows no changes, and the state bucket carries both tags.
