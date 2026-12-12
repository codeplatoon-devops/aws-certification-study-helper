output "account_id" {
  description = "Account this stack is bound to."
  value       = data.aws_caller_identity.current.account_id
}

output "identity_center_instance_arn" {
  description = "IAM Identity Center instance ARN."
  value       = local.instance_arn
}

output "identity_store_id" {
  description = "Identity Store ID for the Code Platoon directory."
  value       = local.identity_store_id
}

output "foxtrot_students_group_id" {
  description = "Identity Store group ID for foxtrot-students."
  value       = aws_identitystore_group.foxtrot_students.group_id
}

output "budget_name" {
  description = "Monthly tag-filtered cost budget."
  value       = aws_budgets_budget.study_helper.name
}

output "saml_application_arn" {
  description = "Console-created SAML application ARN, when provided."
  value       = var.saml_application_arn
}

output "saml_metadata_url" {
  description = "Identity Center SAML metadata URL for the Cognito IdP. Empty until copied from the console application in Phase 2."
  value       = var.saml_metadata_url
}

output "saml_issuer_url" {
  description = "Identity Center SAML issuer URL for the Cognito IdP. Empty until copied from the console application in Phase 2."
  value       = var.saml_issuer_url
}
