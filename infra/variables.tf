variable "budget_limit_usd" {
  description = "Monthly cost ceiling for resources tagged Project=aws-cert-study."
  type        = number
  default     = 100
}

variable "budget_notification_emails" {
  description = "Inboxes that receive ACTUAL alerts at 80 and 100 percent and a FORECASTED alert at 100 percent."
  type        = list(string)

  validation {
    condition = length(var.budget_notification_emails) > 0 && alltrue([
      for email in var.budget_notification_emails : can(regex("^[^@[:space:]]+@[^@[:space:]]+\\.[^@[:space:]]+$", email))
    ])
    error_message = "Set budget_notification_emails to at least one address. Apply refuses to create a silent budget."
  }
}

variable "saml_application_arn" {
  description = "ARN of the console-created Identity Center custom SAML application. Leave empty until that application exists."
  type        = string
  default     = ""

  validation {
    condition = (
      var.saml_application_arn == "" ||
      can(regex("^arn:aws:sso::388691194728:application/ssoins-722331951ebea01a/apl-[0-9a-f]+$", var.saml_application_arn))
    )
    error_message = "saml_application_arn must be empty or an application in Identity Center instance ssoins-722331951ebea01a in account 388691194728."
  }
}

variable "saml_metadata_url" {
  description = "Identity Center SAML metadata URL copied from the console application. Phase 2 gives this to Cognito. Leave empty until the application exists."
  type        = string
  default     = ""
}

variable "saml_issuer_url" {
  description = "Identity Center SAML issuer URL copied from the console application. Leave empty until the application exists."
  type        = string
  default     = ""
}
