locals {
  budget_notifications = [
    { threshold = 80, notification_type = "ACTUAL" },
    { threshold = 100, notification_type = "ACTUAL" },
    { threshold = 100, notification_type = "FORECASTED" },
  ]
}

resource "aws_budgets_budget" "study_helper" {
  name         = "aws-cert-study-foxtrot"
  budget_type  = "COST"
  limit_amount = tostring(var.budget_limit_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  cost_filter {
    name = "TagKeyValue"
    values = [
      "user:Project$aws-cert-study",
    ]
  }

  # TagKeyValue values for one key are OR. A second block with the same name
  # would not AND Cohort. This budget matches Project only. Cohort is still
  # applied on resources so Cost Explorer can group it after the tag is active.
  dynamic "notification" {
    for_each = local.budget_notifications
    content {
      comparison_operator        = "GREATER_THAN"
      threshold                  = notification.value.threshold
      threshold_type             = "PERCENTAGE"
      notification_type          = notification.value.notification_type
      subscriber_email_addresses = var.budget_notification_emails
    }
  }

  lifecycle {
    precondition {
      condition     = data.aws_caller_identity.current.account_id == local.expected_account_id
      error_message = "Refusing to create a budget outside Code Platoon account 388691194728."
    }
  }
}
