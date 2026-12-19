# Move production off the Amplify sandbox

Sign-off required. This creates a new environment and moves live data. Juniors prepare this note and the `amplify.yml` backend phase. The instructor creates the Amplify app and runs cutover.

Live stack today: `amplify-awscertificationstudyhelper-foxtrot-sandbox-1b01be6813`, tagged `amplify:deployment-type=sandbox`. The materials bucket is tagged `aws-cdk:auto-delete-objects=true`. Do **not** run `ampx sandbox delete` on foxtrot.

Item 5 (per-environment IDs) must be merged first. A second environment cannot deploy while the Cognito prefix `foxtrot-cert-study` is the only allowed value.

## Prep already in git

[amplify.yml](../../amplify.yml) now has:

```yaml
backend:
  phases:
    build:
      commands:
        - npm ci --cache .npm --prefer-offline
        - npx ampx pipeline-deploy --branch $AWS_BRANCH --app-id $AWS_APP_ID
```

## Data that must move

- DynamoDB tables, especially `BankItem` (reviewed bank).
- S3 objects in the materials bucket (`private/materials/`, `class-library/`, `rag-index/`, `doc-snapshots/`).
- `DRAW_TOKEN_SECRET` as an Amplify **branch** secret in the console, not a sandbox secret.
- Cognito users cannot be copied as passwords; Identity Center federation recreates users on first sign-in. Attempts and profiles are keyed by Cognito `sub`, so export/import must keep the new pool's `sub` mapping or accept that students start fresh. Prefer exporting rows and rewriting `owner`/`sub` only if the instructor chooses to preserve history.

## Instructor steps

1. Confirm account `388691194728` with profile `codeplatoon`.
2. Create the Amplify app from this repository (`github.com/<owner>/<repo>` form).
3. Create service role `AmplifyBackendRole-<APP_ID>` with trust `amplify.amazonaws.com` and attach `AmplifyBackendDeployFullAccess`. Attach the role to the app.
4. Create branch `staging`. Set branch secrets and `ALARM_EMAILS`.
5. Deploy `staging`. Smoke test sign-in, bank draw, tutor, materials.
6. The new user pool gets a new Cognito domain prefix. Update the Identity Center SAML ACS URL, audience, and start URL. See [infra/SAML_APPLICATION.md](../../infra/SAML_APPLICATION.md).
7. Cut over `main`. Update Cognito callback URLs if the hosted site URL changes.
8. Leave the foxtrot sandbox running for one clean week.
9. Retiring the sandbox is a separate sign-off. Confirm deletion protection and RETAIN on tables, user pool, and materials bucket before any delete. Auto-delete can empty student uploads even when the bucket itself is retained.

## Done when

`amplify list-branches` shows `main` deployed from a commit, the stack is tagged `amplify:deployment-type=branch`, and nobody runs `sandbox` against production.
