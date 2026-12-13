# Identity Center custom SAML application

Terraform cannot create this application. The IAM Identity Center `CreateApplication` API creates custom OAuth applications only. A custom SAML 2.0 application is created in the console during Phase 2, after the Cognito user-pool domain exists. Do not point it at the personal Paramedic pool.

Terraform is the only step that assigns `foxtrot-students`. Do not assign that group in the console. A console assignment is not adopted by Terraform, and the later apply fails on a conflict.

## When the Cognito domain exists

1. IAM Identity Center, region `us-east-1`, account `388691194728`.
2. Applications, Add application, Custom application, SAML 2.0.
3. Display name: `AWS Certification Study Helper`. The name must match exactly. Terraform checks it before assigning the group.
4. Copy the IAM Identity Center SAML metadata URL and the issuer URL.
5. Application ACS URL:

   `https://<cognito-domain-prefix>.auth.us-east-1.amazoncognito.com/saml2/idpresponse`

   The `/oauth2/idpresponse` path is the Cognito app-client callback. It is not the SAML ACS URL.
6. Application SAML audience:

   `urn:amazon:cognito:sp:<user-pool-id>`
7. Attribute mappings: `Subject` to `${user:subject}` (persistent), `email` to `${user:email}` (basic), and `given_name` to `${user:givenName}` (basic). Cognito maps that `given_name` assertion onto the user pool attribute in `amplify/backend.ts`. When school sign-in sends a given name, the tutor uses that name. A name saved in Settings is used only when school sign-in sends none. The email local-part is the last fallback, and only when it looks like a name.
8. Leave assignment required. Do not assign a group on this screen.
9. In `terraform.tfvars`, set `saml_application_arn`, `saml_metadata_url`, and `saml_issuer_url`. The ARN must look like `arn:aws:sso::388691194728:application/ssoins-722331951ebea01a/apl-...`. Then run `terraform plan`. Terraform assigns `foxtrot-students`. Custom SAML apps reject the assignment-configuration API, so leave assignment required on in the console.

## Portal tile

Checked 2026-12-12. The application is enabled. `sso-admin update-application` returns `ValidationException` for this custom SAML application, so the start URL is a console edit.

The live start URL still returns students to `http://localhost:5173/`. In the application, keep the sign-in origin as an application URL and replace that URL with:

`https://foxtrot-cert-study.auth.us-east-1.amazoncognito.com/oauth2/authorize?client_id=3v99agmlddbcnvqgaqu3vr3iav&response_type=code&scope=openid+email+profile&redirect_uri=https%3A%2F%2Fdlevq3gifcrp9.cloudfront.net%2F&identity_provider=CodePlatoonIDC`

Do not change the group assignment from this screen.

## Bedrock

Checked read-only on 2026-12-12 in `us-east-1`:

- Inference profile `us.xai.grok-4.7` is listed `ACTIVE`.
- Foundation model `amazon.titan-embed-text-v2:0` is listed `ACTIVE`.

`ACTIVE` means the catalog lists the model. It is not an `InvokeModel` result. A marketplace subscription can still block the first Grok call. The Amplify function role still needs invoke permission, and Phase 3 should call Grok through an application inference profile tagged `Project=aws-cert-study` so this budget can see that spend. That profile stays out of this Terraform stack.
