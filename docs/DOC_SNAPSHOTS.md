# Official documentation snapshots

Instructors use this when a new cohort needs practice questions grounded in current AWS documentation. The question text is generated from pages fetched that week. The inherited CLF and AIF CSV bank is not re-read row by row.

Study aid only. This is not official AWS exam content.

## What is stored where

| Piece                                 | Where it lives                                                                                       | How long                                |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Page text                             | `s3://amplify-awscertifications-studymaterialsbuckete077-5cfmkdpn79pe/doc-snapshots/<date>/<id>.txt` | 21 days from upload, then S3 deletes it |
| Source URL list                       | [`question-banks/doc-sources.json`](../question-banks/doc-sources.json)                              | Stays in git                            |
| Student uploads and the class library | Other prefixes in the same bucket                                                                    | Not covered by this expiry              |

The 21-day rule is only on the `doc-snapshots/` prefix. Private materials and `class-library/` are left alone. The same rule is in `amplify/backend.ts` as `expire-doc-snapshots-21-days` so a later Amplify backend deploy keeps it.

Re-uploading an object starts a new 21-day clock. Run the refresh at the start of a cohort. If that cohort is still in session on day 21, run it again so the pages the current questions were written from do not disappear mid-class.

## Refresh

From the repo root, with the Code Platoon account (`388691194728`):

```bash
export AWS_PROFILE=codeplatoon
export AWS_REGION=us-east-1
aws sts get-caller-identity
npm run docs:refresh -- --dry-run
npm run docs:refresh
```

The script reads `Source:` URLs on `valid` rows in `question-banks/validated/*/manifest.json`, fetches each page, saves plain text to S3, and writes titles and any new URLs back to `doc-sources.json`. Commit that file when a URL changes. Do not commit the page text.

`--dry-run` still fetches pages and updates `doc-sources.json`. It does not upload to S3.

`--retry-missing` fetches sources already marked `missing`. Without that flag they are skipped.

A generated question is usable for that cohort only when its evidence sentence appears in the snapshot just fetched (`quoteGroundedInContext`). A failed quote drops the item. That mechanical check replaces a TA pass over the old 500-row CSV bank. The fresh set is what students practice. The old bank is not promoted back to `valid` by this job.

## When a URL moves or dies

The refresh follows HTTP redirects. If AWS serves the same document at a new address, the script writes that address into `url` and appends the old one to `previousUrls`. The source `id` stays the same, so later cohorts still know which document it is.

If the response is 404, or the connection fails, the source is marked `missing` and nothing is uploaded for it. The script does not pick a replacement page on its own. A guessed URL would ground new questions in the wrong document.

To repair a missing source:

1. Read `title` and `lastError` on that entry in `question-banks/doc-sources.json`.
2. Search that title on [AWS documentation](https://docs.aws.amazon.com/). Use an `https://docs.aws.amazon.com/` or `https://aws.amazon.com/` page. Do not point the entry at a blog, a mirror, or an unofficial question site.
3. Set `url` to the new page. Leave the dead address in `previousUrls`. Set `status` to `active` and clear `lastError`.
4. Run `npm run docs:refresh` again and commit `doc-sources.json`.

Example after a move that the script already followed:

```json
{
  "id": "docs-aws-whitepapers-aws-overview-global-infrastructure-html",
  "url": "https://docs.aws.amazon.com/whitepapers/latest/aws-overview/global-infrastructure.html",
  "previousUrls": [],
  "status": "active",
  "title": "Global infrastructure"
}
```

Example an instructor repairs by hand:

```json
{
  "id": "docs-aws-whitepapers-aws-overview-global-infrastructure-html",
  "url": "https://docs.aws.amazon.com/whitepapers/latest/aws-overview/global-infrastructure.html",
  "previousUrls": [
    "https://docs.aws.amazon.com/old-path/global-infrastructure.html"
  ],
  "status": "active"
}
```
