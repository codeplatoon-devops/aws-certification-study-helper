# Host the static site from infrastructure as code

Sign-off required if the live URL changes. Cognito callbacks and the Identity Center start URL use `https://dlevq3gifcrp9.cloudfront.net/`.

## Preferred path

If [migrate-off-sandbox.md](./migrate-off-sandbox.md) moves production to Amplify Hosting, Amplify serves `dist/`. Retire the create-bucket / create-distribution path in [scripts/deploy-web.sh](../../scripts/deploy-web.sh). Keep a sync-and-invalidate script only if something still publishes outside Amplify Hosting.

## If CloudFront stays

Define the site in `backend.createStack('hosting')`:

- S3 origin with Origin Access Control
- `CachePolicy.CACHING_OPTIMIZED` (not legacy `ForwardedValues`)
- `ResponseHeadersPolicy.SECURITY_HEADERS`
- `enforceSSL: true` on the web bucket
- bucket versioning
- access logging
- tags `Project=aws-cert-study` and `Cohort=foxtrot`
- CloudFront Function SPA fallback only for paths with no file extension

Do not point DNS or Cognito at a new distribution until the instructor approves. The current distribution is `E122ZDHYHNKFE3`.

Live gaps on that distribution (read 2026-12-19): legacy `ForwardedValues`, no response headers policy, access logging off, 403/404 rewritten to `index.html` with status 200, web bucket versioning off, no SSL-only deny.

## Done when

The site is served from a distribution or Amplify Hosting app defined in code, and `deploy-web.sh` only syncs files and invalidates cache.
