# Terraform glue (Code Platoon)

Account: `388691194728` · Profile: `codeplatoon` · Region: `us-east-1`

This stack owns account glue only:

- Identity Center group `foxtrot-students`
- Assignment of that group after the console SAML application ARN passes the name and provider checks
- Monthly $100 cost budget filtered to tag `Project=aws-cert-study`
- Tags `Project=aws-cert-study` and `Cohort=foxtrot` on these resources

Amplify Gen 2 owns Cognito, AppSync, Lambda, Storage, and hosting. The same two tags are applied to every stack in `amplify/backend.ts`. They take effect on the next Amplify backend or hosting deploy. `Project` and `Cohort` are already active cost allocation tags in this account (checked 2026-12-12). This budget still does not see Amplify spend until those resources carry `Project=aws-cert-study`. Tutor chat currently uses `amazon.nova-pro-v1:0`. The tagged application inference profile `aws-cert-study-foxtrot-grok` remains available (`Project=aws-cert-study`, `Cohort=foxtrot`). Cost Explorer can take up to 24 hours to show those tags. Calls on the untagged system profile `us.xai.grok-4.7` stay outside this $100 filter.

The custom SAML application is console-only. Steps are in [`SAML_APPLICATION.md`](./SAML_APPLICATION.md). Terraform assigns `foxtrot-students`. The console must not assign that group first.

Alerts require at least one address in `budget_notification_emails`. They send ACTUAL at 80 and 100 percent, and FORECASTED at 100 percent. The local gitignored `terraform.tfvars` holds a temporary personal inbox until the Code Platoon budget notification method is known. That inbox must confirm the AWS Budgets subscription email or the alerts never arrive.

## Plan

```bash
aws sts get-caller-identity --profile codeplatoon   # must be 388691194728
cd infra
cp terraform.tfvars.example terraform.tfvars        # put a real inbox in the copy
terraform init
terraform plan
```

`terraform.tfvars` is gitignored. State is still local until the instructor runs [docs/runbooks/terraform-remote-state.md](../docs/runbooks/terraform-remote-state.md). Do not copy `backend.tf.example` to `backend.tf` until that migrate is approved.

Phase 2 copies the SAML metadata URL and issuer into `saml_metadata_url` and `saml_issuer_url` after the console application exists. Those outputs stay empty until then.
