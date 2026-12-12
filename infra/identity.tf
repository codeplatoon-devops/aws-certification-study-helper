data "aws_caller_identity" "current" {}

data "aws_ssoadmin_instances" "this" {}

locals {
  expected_account_id = "388691194728"
  instance_arn        = one(data.aws_ssoadmin_instances.this.arns)
  identity_store_id   = one(data.aws_ssoadmin_instances.this.identity_store_ids)
}

resource "aws_identitystore_group" "foxtrot_students" {
  identity_store_id = local.identity_store_id
  display_name      = "foxtrot-students"
  description       = "AICO Foxtrot students for the AWS Certification Study Helper"

  lifecycle {
    precondition {
      condition     = data.aws_caller_identity.current.account_id == local.expected_account_id
      error_message = "Refusing to manage Identity Center outside Code Platoon account 388691194728."
    }

    precondition {
      condition = (
        (var.saml_metadata_url == "" && var.saml_issuer_url == "") ||
        (startswith(var.saml_metadata_url, "https://") && startswith(var.saml_issuer_url, "https://"))
      )
      error_message = "Set both saml_metadata_url and saml_issuer_url to https URLs, or leave both empty until the console application exists."
    }
  }
}

data "aws_ssoadmin_application" "study_helper" {
  count = var.saml_application_arn == "" ? 0 : 1

  application_arn = var.saml_application_arn
}

resource "aws_ssoadmin_application_assignment" "foxtrot_students" {
  count = var.saml_application_arn == "" ? 0 : 1

  application_arn = var.saml_application_arn
  principal_id    = aws_identitystore_group.foxtrot_students.group_id
  principal_type  = "GROUP"

  lifecycle {
    precondition {
      condition = (
        data.aws_ssoadmin_application.study_helper[0].name == "AWS Certification Study Helper" &&
        data.aws_ssoadmin_application.study_helper[0].application_provider_arn == "arn:aws:sso::aws:applicationProvider/custom-saml" &&
        data.aws_ssoadmin_application.study_helper[0].instance_arn == local.instance_arn
      )
      error_message = "saml_application_arn must be the custom SAML application named AWS Certification Study Helper in this Identity Center instance."
    }
  }
}

# Custom SAML applications reject PutApplicationAssignmentConfiguration.
# Assignment required is already true on this app from the console setup.
# Do not add aws_ssoadmin_application_assignment_configuration back.
