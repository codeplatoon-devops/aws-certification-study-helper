provider "aws" {
  region              = "us-east-1"
  profile             = "codeplatoon"
  allowed_account_ids = ["388691194728"]

  default_tags {
    tags = {
      Project = "aws-cert-study"
      Cohort  = "foxtrot"
    }
  }
}
