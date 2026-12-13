# InfraAgent

Reviewed 2026-12-13. Product code was not edited. No `terraform apply` and no mutating AWS API calls. Provider docs are hashicorp/aws **6.75.0**, the version pinned in `infra/.terraform.lock.hcl` and required by `infra/versions.tf` (`~> 6.75.0`). Live reads used profile `codeplatoon` in `us-east-1`: `sts get-caller-identity`, Identity Center describe/list, Identity Store membership count, Budgets describe, and Cost Explorer `list-cost-allocation-tags`.

## Surface

Terraform in `infra/` is account glue, not the app. Amplify owns Cognito, data, and hosting.

| File | What it does |
| --- | --- |
| `infra/versions.tf` | Terraform `>= 1.5.0`, AWS provider `~> 6.75.0` |
| `infra/providers.tf` | Region, profile, account allow-list, default tags |
| `infra/variables.tf` | Budget amount and inboxes, SAML application ARN and URL inputs |
| `infra/identity.tf` | Caller check, Identity Center instance, `foxtrot-students`, application assignment |
| `infra/budget.tf` | Monthly cost budget and email notifications |
| `infra/outputs.tf` | Account, instance, group, budget, SAML values |
| `infra/terraform.tfvars` | Gitignored working values (not quoted here) |
| `infra/SAML_APPLICATION.md` | Console-only custom SAML application |

Instructor gate (`INSTRUCTOR_REVIEW.md:26`): deploy identity is `388691194728` (`codeplatoon`) only.

Resources judged against the provider:

- `aws_identitystore_group` (`identitystore_group`, provider doc 15149644)
- `aws_ssoadmin_application_assignment` (15150408)
- `aws_ssoadmin_application_assignment_configuration` (15150409) — documented, deliberately not declared
- data `aws_ssoadmin_instances` (15148773)
- data `aws_ssoadmin_application` (15148770)
- `aws_budgets_budget` (15149042)
- AWS provider `allowed_account_ids`, `profile`, `region`, `default_tags` (provider overview)

`aws_budgets_budget_action` and `aws_identitystore_group_membership` exist in this provider version and are not declared.

## Critical findings (severity, file:line, documented method, evidence)

**Critical: 0.** Nothing in this stack targets an account other than `388691194728`, and the live caller is that account. The findings below are real, and they are not an account-boundary break.

### High — assignment required is not in Terraform

**Documented method.** `aws_ssoadmin_application_assignment_configuration` argument `assignment_required` (Required): "Indicates whether users must have an explicit assignment to access the application. If `false`, all users have access to the application." The same page says applications require an explicit assignment by default, and deleting the resource returns that default (`assignment_required = true`).

**Code.** `infra/identity.tf:57-59` refuses to declare that resource:

```57:59:infra/identity.tf
# Custom SAML applications reject PutApplicationAssignmentConfiguration.
# Assignment required is already true on this app from the console setup.
# Do not add aws_ssoadmin_application_assignment_configuration back.
```

`infra/SAML_APPLICATION.md:23` says the same: custom SAML apps reject the assignment-configuration API, so assignment required stays a console setting. `infra/SAML_APPLICATION.md:5` says Terraform is the only step that assigns `foxtrot-students`.

**Evidence.** A read of `get-application-assignment-configuration` on the application ARN in state returned `AssignmentRequired: true`. `list-application-assignments` returned one assignment, principal type `GROUP`, and that principal is the Terraform group. Data source `aws_ssoadmin_application` exports `name`, `application_provider_arn`, `instance_arn`, `status`, and `portal_options`. It does not export `assignment_required`, so the preconditions at `infra/identity.tf:45-54` cannot see this flag. A console change to `false` would give every user in this Identity Center instance access to the SAML app, and `terraform plan` would show no diff. The write API was not called, so the comment that `PutApplicationAssignmentConfiguration` is rejected is unverified in this review. The live value is still true.

Group membership is also outside Terraform. The provider resource `aws_identitystore_group_membership` is not in `infra/`. A read of `list-group-memberships` for the state group returned 33 memberships. Apply will not drop them, because they are not a separate managed resource. Destroy of `aws_identitystore_group.foxtrot_students` would delete the group those 33 memberships hang on. There is no `prevent_destroy`.

### High — the budget alerts; it does not cap spend, and it ignores Cohort

**Documented method.** `aws_budgets_budget` "tracks" cost and sends notifications. `notification.comparison_operator` is `LESS_THAN`, `EQUAL_TO`, or `GREATER_THAN`. `notification.subscriber_email_addresses` or SNS is required for a notification. `cost_filter` name `TagKeyValue` uses values in the form `user:<key>$<value>` (provider example: `user:business-unit$human_resources`). Several values in one filter are not an AND across tag keys. AND of two tags is `filter_expression` with two `and` operands, each a `tags` block, and `filter_expression` requires `metrics` and conflicts with `cost_filter`. `account_id` is optional and "uses the current user's account ID by default if omitted." Stopping or restricting resources is a different resource, `aws_budgets_budget_action`, which this stack does not declare. `tags` on the budget, including provider `default_tags`, tag the budget object. They do not change which other resources the filter counts.

**Code.** `infra/variables.tf:2` calls `budget_limit_usd` a "Monthly cost ceiling". The resource is notifications only (`infra/budget.tf:9-35`): `COST`, `MONTHLY`, limit from the variable (default 100 at `infra/variables.tf:4`), three `GREATER_THAN` / `PERCENTAGE` notifications at 80 actual, 100 actual, and 100 forecasted. The only filter is `user:Project$aws-cert-study` (`infra/budget.tf:16-21`). The next comment states the consequence (`infra/budget.tf:23-25`): the budget matches Project only and does not AND `Cohort`. No `aws_budgets_budget_action` exists under `infra/`.

**Evidence.** Live `describe-budget` shows limit 100 USD, monthly, filter `TagKeyValue = user:Project$aws-cert-study`, account `388691194728`. `describe-budget-actions-for-budget` returned 0 actions. Notifications match the three `GREATER_THAN` rows. `GREATER_THAN` is the documented operator; this file does not claim the alert fires when the percentage is equal to the threshold. `infra/variables.tf:8` says the inboxes "receive ACTUAL alerts at 80 and 100 percent", which is looser than that operator. Cost allocation tags `Project` and `Cohort` are both Active (user-defined). Cohort being active does not put it in the filter. Any spend in this account with `Project=aws-cert-study` counts, including another cohort or experiment. Spend without that tag does not count, so an untagged resource can pass the "$100" number without a notification. The budget object's own tags in state are `Project=aws-cert-study` and `Cohort=foxtrot` via provider `default_tags` (`infra/providers.tf:6-10`). Those tags do not define the filter.

`aws_identitystore_group` and `aws_ssoadmin_application_assignment` have no `tags` argument. Provider `default_tags` applies only to "resources that implement `tags`". `infra/README.md:10` says the two tags are on "these resources". They are on the budget resource. They are not on the group or the assignment.

### Medium — SAML metadata and issuer are not tied to the application

**Documented method.** `aws_ssoadmin_application_assignment` requires `application_arn`, `principal_id`, and `principal_type` (`USER` or `GROUP`). It has no metadata URL argument. Data `aws_ssoadmin_application` does not export the SAML metadata or issuer URL. It does export `portal_options.sign_in_options.application_url`, `status`, and `application_account`.

**Code.** `infra/identity.tf:22-28` only checks that `saml_metadata_url` and `saml_issuer_url` are both empty or both `https://`. That precondition sits on the group, which does not use the URLs. The assignment preconditions (`infra/identity.tf:47-50`) check application name `AWS Certification Study Helper`, provider `arn:aws:sso::aws:applicationProvider/custom-saml`, and instance ARN. They do not check `status` or `application_account`. The URLs are outputs (`infra/outputs.tf:31-38`). Cognito does not read those outputs. `amplify/backend.ts:57-59` hardcodes a metadata URL and comments that it is the same value as `infra/terraform.tfvars`.

**Evidence.** Gitignored `terraform.tfvars` has both URLs on `https://portal.sso.us-east-1.amazonaws.com`, and the metadata URL equals the string in `amplify/backend.ts:58-59`. The application ARN matches the account and instance regex in `infra/variables.tf:25-29`. Live `describe-application` shows name `AWS Certification Study Helper`, status `ENABLED`, provider `custom-saml`, and the same instance id. Today the copies match. Terraform will still apply if a future tfvars URL is a different `https://` host, because nothing compares the variable to the application or to `backend.ts`.

### Low — local state is the only record of the group and assignment

`infra/README.md:28` says state stays local and is gitignored. `.gitignore:20-21` ignores `*.tfstate`. There is no `backend` block in `infra/versions.tf`. That does not weaken `allowed_account_ids`. It does mean a lost state file is not recovered from a remote backend. Re-creating `aws_identitystore_group` would make a new group id. The provider import id is `identity_store_id/group_id` (`aws_identitystore_group` Import). The assignment import id is `application_arn,principal_id,principal_type`.

## Passing checks

### Account boundary (instructor gate)

**Documented method.** Provider argument `allowed_account_ids`: "List of allowed AWS account IDs to prevent you from mistakenly using an incorrect one (and potentially end up destroying a live environment)." It conflicts with `forbidden_account_ids`. When it is set, Terraform resolves the caller account (for normal credentials, `sts:GetCallerIdentity` is one of the methods) and compares it to the list. `profile` selects a named profile. `region` is the region where the provider operates.

**Code.** `infra/providers.tf:2-4` sets `region = "us-east-1"`, `profile = "codeplatoon"`, and `allowed_account_ids = ["388691194728"]`. A shell `AWS_PROFILE` pointing at another account does not override this profile argument. If the `codeplatoon` profile itself is ever pointed at a different account, the allow-list still fails the provider before apply.

**Second gate.** `infra/identity.tf:6` sets `expected_account_id = "388691194728"`. The group (`infra/identity.tf:16-20`) and the budget (`infra/budget.tf:37-41`) both precondition `data.aws_caller_identity.current.account_id == local.expected_account_id`. The budget omits `account_id`, so the provider uses the current account, which the allow-list already constrained.

**ARN pin.** `infra/variables.tf:25-29` rejects a SAML application ARN unless it is empty or matches `arn:aws:sso::388691194728:application/ssoins-722331951ebea01a/apl-` plus hex. That is a string check, not a live check. The live check is the data source plus `infra/identity.tf:50` (`instance_arn == local.instance_arn`).

**Evidence.** `aws sts get-caller-identity --profile codeplatoon` returned account `388691194728`. State for `data.aws_caller_identity.current` is the same account. The budget id in state is `388691194728:aws-cert-study-foxtrot`. The application ARN in state is in that account and instance `ssoins-722331951ebea01a`. This passes `INSTRUCTOR_REVIEW.md:26`.

### Identity Center instance selection fails closed

**Documented method.** Data `aws_ssoadmin_instances` exports a set of `arns` and `identity_store_ids`. The provider example takes `tolist(...)[0]`, which silently picks one element when the set has several. This stack uses `one()` (`infra/identity.tf:6-7`), which errors unless the set has exactly one element.

**Evidence.** `list-instances` in `us-east-1` returned 1 instance. State `arns` is `arn:aws:sso:::instance/ssoins-722331951ebea01a` (Identity Center instance ARNs do not carry the account id; the account pin is the caller and the application ARN). State `identity_store_ids` has one id, and the group uses it (`infra/identity.tf:12`).

### Group and assignment match the provider contract

**Documented method.** `aws_identitystore_group` requires `identity_store_id`. `display_name` and `description` are optional. `aws_ssoadmin_application_assignment` Group example sets `principal_id` to the group's `group_id` and `principal_type` to `GROUP`.

**Code.** `infra/identity.tf:11-14` and `infra/identity.tf:38-43` follow that example. The assignment is created only when `saml_application_arn` is non-empty (`count` at `infra/identity.tf:39`).

**Evidence.** State group `display_name` is `foxtrot-students`. State assignment `principal_type` is `GROUP` and its principal id is that group's `group_id`. Live assignment list matches that group and no other principal.

### Application name, provider, and instance are checked before assignment

**Documented method.** Data `aws_ssoadmin_application` requires `application_arn` and exports `name`, `application_provider_arn`, and `instance_arn`.

**Code.** `infra/identity.tf:32-36` reads the ARN from the variable. `infra/identity.tf:47-50` requires the name, `arn:aws:sso::aws:applicationProvider/custom-saml`, and the instance from `aws_ssoadmin_instances`.

**Evidence.** State and live `describe-application` both show that name, that provider, status `ENABLED`, and instance `ssoins-722331951ebea01a`. The custom SAML application itself is console-only (`infra/SAML_APPLICATION.md:3`, `infra/README.md:14`). Terraform does not create it. That matches the file, and it is not a missing `aws_ssoadmin_application` resource hiding in this review.

### Budget shape matches the provider for a tagged cost alert

**Documented method.** Required: `budget_type`, `time_unit` (`MONTHLY` is valid). The tag filter example uses `cost_filter` name `TagKeyValue` and `user:<key>$<value>`. Notification blocks require `comparison_operator`, `notification_type` (`ACTUAL` or `FORECASTED`), `threshold`, and `threshold_type` (`PERCENTAGE` or `ABSOLUTE_VALUE`).

**Code.** `infra/budget.tf:9-35` sets those fields. `infra/variables.tf:11-16` refuses an empty inbox list and checks a coarse email pattern, so apply cannot create a notification with zero subscribers.

**Evidence.** State and live budget match: name `aws-cert-study-foxtrot`, 100 USD, monthly, one tag filter, three notifications, one subscriber address (address not copied into this report). `infra/README.md:16` says that inbox must confirm the Budgets subscription email or alerts never arrive. Subscription confirmation is not visible on `describe-notifications-for-budget` and was not treated as proven.

### What this stack does not claim to own

Cognito, the SAML ACS URL, and the portal start URL are not Terraform resources here. `infra/SAML_APPLICATION.md:27-31` says the start URL is a console edit because `sso-admin update-application` returned `ValidationException` for this custom SAML app. That write was not repeated.

## Suggested fixes (minimal diff preferred)

1. **Keep assignment required visible.** Do not add `aws_ssoadmin_application_assignment_configuration` until a `terraform plan` shows whether the provider would call `PutApplicationAssignmentConfiguration`. This review did not run that plan and did not call the write. If the plan is rejected with the validation error the comments describe, leave the resource out. Add a read-only check next to the plan steps in `infra/README.md` that fails when `get-application-assignment-configuration` is not `AssignmentRequired: true`. The application data source cannot express that check.

2. **Stop calling the budget a ceiling, and AND the cohort tag.** In `infra/variables.tf:2` and `infra/README.md:9`, name it a monthly alert. Replace the single `cost_filter` with the provider's `filter_expression` AND, which is the documented way to require both tags. `filter_expression` conflicts with `cost_filter` and requires `metrics`:

```hcl
metrics = ["UnblendedCost"]

filter_expression {
  and {
    tags {
      key    = "Project"
      values = ["aws-cert-study"]
    }
  }
  and {
    tags {
      key    = "Cohort"
      values = ["foxtrot"]
    }
  }
}
```

Do not add `aws_budgets_budget_action` in this shared account unless an instructor wants a deny. An action can affect more than this app. The honest control for Foxtrot is the tag filter plus the three notifications that already exist.

3. **One metadata string.** Point `amplify/backend.ts:58-59` at a single source, or add a precondition that `var.saml_metadata_url` equals that constant when it is non-empty. The assignment resource cannot do this by itself. The data source does not return the metadata URL.

4. **Optional one-line precondition** on the assignment, using an attribute the data source does export: `status == "ENABLED"`. Live status is already `ENABLED`. This does not replace finding 1.

5. **Do not add a remote backend in this pass.** Local state is an operational risk for the group id, not an account-boundary hole. If state is lost, import the group with `identity_store_id/group_id` and the assignment with `application_arn,principal_id,principal_type` rather than applying a second group.
