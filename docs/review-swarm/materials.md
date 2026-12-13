# MaterialsAgent

Static review of student materials storage and the class library. No product code was changed. No second user was signed in, and no deployed IAM policy was read back from account `388691194728`. Claims about generated policies come from the Amplify Gen 2 storage contract and from the access-builder and policy factory in this repo's installed `@aws-amplify/backend-storage`.

Docs loaded: [Customize authorization rules (JavaScript)](https://docs.amplify.aws/javascript/build-a-backend/storage/authorization/). The React page is the same contract. Data owner behavior is from the Amplify skill `data-backend.md` (`allow.owner()` is full CRUD for the creator).

## Surface

### Documented storage contract

Amplify Gen 2 storage is deny-by-default. A path is allowed only when `defineStorage` `access` grants it. Paths must not start with `/` and must end with `/*`.

| Method | Contract |
| --- | --- |
| `allow.entity('identity')` | Identity Pool is the only identification method. `{entity_id}` is replaced with that user's identity id. The user can act only under that prefix. Example: identity `user123` can read/write/delete `media/user123/*` and cannot act on any other path. The installed builder attaches this rule only to `authenticatedUserIamRole` and substitutes `${cognito-identity.amazonaws.com:sub}` (`node_modules/@aws-amplify/backend-storage/lib/access_builder.js` 49-63, `constants.js` 1-2). |
| `allow.authenticated.to(['read'])` on a path that contains `{entity_id}` | The token is replaced with `*`. Read applies to files uploaded by any user. The documented profile-picture example is `media/profile-pictures/{entity_id}/*` with entity read/write/delete plus guest and authenticated read. Write and delete stay with the owner. Read covers `media/profile-pictures/*/*`. The builder sets `idSubstitution: '*'` and attaches the rule to the authenticated role only (`access_builder.js` 3-17). |
| `read` vs `list` | `read` is `get` plus `list` (`getUrl`, `downloadData`, `list`, `getProperties`). `list` is `s3:ListBucket` on the bucket, with a `StringLike` condition on `s3:prefix`. The factory turns a prefix `foo/bar/*` into both `foo/bar/*` and `foo/bar/` (`storage_access_policy_factory.js` 52-78). Object get/write/delete are resource ARNs, not a bucket-wide list. |
| Group members | "When a user is part of a group, they are assigned the group role, which means permissions defined for the authenticated role will not apply for this user. To grant access to users within a group, you must explicitly define access permissions for the group against the desired prefix." `allow.groups()` attaches to the group role with `idSubstitution: '*'`. On an `{entity_id}` path, that wildcard is every identity, not the caller's own prefix (`access_builder.js` 35-47). |
| `{entity_id}` placement | The token is the last path segment before `/*`. `media/profile-pictures/{entity_id}/*` is the documented shape. A further segment after `{entity_id}` is invalid. Nested object keys under the trailing `/*` are how uploads are stored. |

`doc-snapshots/` is not a student-materials prefix. It is called out only because `backend.ts` puts a lifecycle rule and a Lambda read grant on the same bucket.

### What this app defines

`amplify/storage/resource.ts` 8-18:

- `private/materials/{entity_id}/*`: `allow.entity('identity').to(['read', 'write', 'delete'])` only.
- `class-library/{entity_id}/*`: `allow.authenticated.to(['read'])` and `allow.entity('identity').to(['write', 'delete'])`.

No `allow.guest`, no `allow.groups`, no `allow.resource` for the study Lambda. Guest identities are also turned off in `amplify/backend.ts` 44-47.

Data models in `amplify/data/resource.ts`:

- `Material` 7-18: personal metadata and `extractedText`. `allow.owner()` only. Full CRUD for the creating user. Classmates do not get read.
- `ClassMaterial` 75-93: same fields. `allow.owner()` plus `allow.authenticated().to(['read'])`. The file comment says any signed-in classmate can read and only the uploading owner can create, update, or delete. `allow.owner()` means any signed-in user can create a row they then own (`data-backend.md`: "Creator has full CRUD").

The Materials page uploads only to the private prefix (`src/pages/MaterialsPage.tsx` 125-140) and lists both models (`77-93`). Class rows have no delete control (`248-293`). Personal rows do (`402-413`).

S3 ownership and Dynamo ownership are different ids, and both are required:

- S3 `{entity_id}` is the identity-pool id (`fetchAuthSession().identityId`, `MaterialsPage.tsx` 125-132; IAM `${cognito-identity.amazonaws.com:sub}`, `backend.ts` 189).
- `allow.owner()` is the user-pool owner field, not the identity-pool id.

`amplify/auth/resource.ts` 5 says the isolation key for materials is Cognito `sub`. That sentence covers the Dynamo owner. It does not describe the S3 prefix.

## Critical findings (severity, file:line, documented method, evidence)

### 1. High — group roles can list the whole materials bucket

**Where:** `amplify/backend.ts` 191-208, attached to `bank-reviewers` and `cohort-reports` at 211-215.

**Documented method:** `read` includes `list`, and `list` is `s3:ListBucket` with `StringLike` `s3:prefix` limited to the granted prefixes (`storage_access_policy_factory.js` 52-62 and 72-78). Group members do not receive the authenticated role's storage policy, so a group grant has to repeat that prefix scope. The comment at `backend.ts` 185-187 says these roles should get the same private prefix and must not be granted another identity's files.

**Evidence:** `ownStorageStatements()` grants `s3:GetObject`, `s3:PutObject`, and `s3:DeleteObject` on `private/materials/${identitySub}/*` and `class-library/${identitySub}/*` (193-198), and `s3:GetObject` on `class-library/*` (200-203). Those object ARNs match the entity prefix and the documented authenticated-read wildcard. The third statement does not:

```204:207:amplify/backend.ts
    new PolicyStatement({
      actions: ['s3:ListBucket'],
      resources: [materialsBucketArn],
    }),
```

There is no `conditions` block. `s3:ListBucket` on the bucket ARN with no `s3:prefix` condition allows `ListObjects` for any prefix, including the empty prefix. A user whose credentials are the `bank-reviewers` or `cohort-reports` role can list:

- `private/materials/<other-identity-id>/<uuid>-<filename>` for every student (identity ids and sanitized filenames)
- every `class-library/` key (intended)
- `rag-index/*` and `doc-snapshots/*` (same bucket; not student uploads)

Object bytes of another student's private prefix are not granted. `GetObject` stays on the caller's identity prefix and on `class-library/*`. This is key disclosure, not a download of private PDFs. The Materials page never calls Storage `list`; it lists Dynamo models. The hole is the role policy, usable with the Storage `list` API or `ListObjectsV2` under those group credentials.

Ordinary signed-in users who are in neither group still use `authenticatedUserIamRole`. `allow.entity('identity')` is attached only to that role, and its list condition is prefix-scoped. This finding does not apply to them.

**Do not "fix" this with `allow.groups(...).to(['read','write','delete'])` on `private/materials/{entity_id}/*`.** Group rules substitute `*` for `{entity_id}` (`access_builder.js` 35-47). That would grant those groups get/put/delete on every student's private objects. The hand-written identity-sub ARNs at `backend.ts` 193-198 are the right shape. Only the list statement is wrong.

### 2. High — any signed-in user can publish into the shared class corpus

**Where:** `amplify/storage/resource.ts` 14-17, `amplify/data/resource.ts` 90-93, consumed by `src/lib/listAll.ts` 46-63 and then Tutor, Practice, Flashcards, and schedule (`src/pages/TutorPage.tsx` 386, `src/pages/PracticeTestPage.tsx` 287, `src/pages/FlashcardsPage.tsx` 114, `src/lib/schedule.ts` 72).

**Documented method:** `allow.authenticated.to(['read'])` on `{entity_id}` is a wildcard read, and `allow.entity('identity').to(['write', 'delete'])` lets every authenticated identity write its own prefix. That is the profile-picture pattern, and the storage file implements it. `allow.owner()` additionally lets every signed-in user create records they own.

**Evidence:** The storage comment (`amplify/storage/resource.ts` 3-6) matches that pattern: classmates can read; each identity can write under its own `entity_id`. It does not say "admin only."

The Materials page says otherwise. The class library empty state tells students an admin runs `npm run upload:course` (`src/pages/MaterialsPage.tsx` 241-245). The page itself only uploads to `private/materials/${identityId}/...` (132-140). Nothing in storage or data restricts `class-library/` writes or `ClassMaterial.create` to an admin. There is no publishers group in `amplify/auth/resource.ts` 12-17 (groups are `bank-reviewers` and `cohort-reports` only).

A signed-in student can:

1. `uploadData` to `class-library/<their identity id>/...`, which `allow.entity('identity')` allows, and which `scripts/upload-course-context.mjs` 76-79 already uses for the course pack.
2. `ClassMaterial.create` with arbitrary `extractedText` and `extractStatus: 'ready'`. `allow.owner()` authorizes that create. The UI not showing the button does not remove the API.

Every other signed-in user can read that row (`allow.authenticated().to(['read'])`). `listStudyMaterials` merges class rows over personal rows on the same filename (`src/lib/listAll.ts` 56-62). Tutor and practice load that merged list. A classmate's injected `extractedText` becomes study context for the cohort. S3 bytes are shared too, because authenticated read on this path is `class-library/*`.

This is shared-corpus integrity. It is not a way to read another student's `Material` row or `private/materials/` object.

### 3. Medium — personal upload can leave an object and can exceed the Dynamo item

**Where:** `src/pages/MaterialsPage.tsx` 134-173 and 188-197.

**Documented method:** Not an Amplify access-rule break. The page's own contract is a private object plus a `Material` row whose `extractStatus` is `ready` or `failed` (`142-168`).

**Evidence:**

- `uploadData` runs before `Material.create` (134-169). If create fails, the page throws (171-172) and does not `remove` the object. The file remains under the caller's private prefix with no row, so the table cannot delete it.
- `extractedText` is the full browser extraction (146-165). The course upload script truncates at 80,000 characters (`scripts/upload-course-context.mjs` 39 and 146-155). The page does not. The file-size cap is 15 MB (118-120). Extracted text from a large DOCX can exceed the DynamoDB 400 KB item limit. Create then fails and the S3 object is already stored.
- Delete treats every `remove` failure as success and still deletes the row (192-205). A transient S3 error drops the only pointer to the object.
- `extractStatus` is set to `ready` or `failed` before create (143-158). The enum also allows `pending` (`amplify/data/resource.ts` 14 and 86). This page never writes `pending`. The Pending badge (`MaterialsPage.tsx` 284-286 and 398-400) is for null or any other value. Empty or failed extraction still creates the row and keeps the file (147-150, 175-178). Practice only uses `extractStatus === 'ready'` (`src/lib/materialContext.ts` 105). Failed personal files stay out of that context. The client chooses the status. For `Material`, that only affects the owner's own context. For `ClassMaterial`, the same trust is finding 2.

### 4. Note — `doc-snapshots/` lifecycle (not student materials)

**Where:** `amplify/backend.ts` 139-151.

The study Lambda gets `grantRead` on `rag-index/*` and `doc-snapshots/*` (140-141). A lifecycle rule `expire-doc-snapshots-21-days` expires `doc-snapshots/` after 21 days (144-148). The comment on 142-143 says student uploads and the class library are not under that prefix. `defineStorage` does not grant `doc-snapshots/` to guests, authenticated users, or groups (`amplify/storage/resource.ts` 10-18). Personal keys are `private/materials/...` and class keys are `class-library/...`. The 21-day rule does not cover those prefixes.

The group `ListBucket` in finding 1 is the only student-role path that can see `doc-snapshots/` key names. It still does not grant `GetObject` on that prefix.

## Passing checks

- **Private object ownership matches `allow.entity('identity')`.** The page refuses to upload without `identityId` (`MaterialsPage.tsx` 125-129) and writes `private/materials/${identityId}/${uuid}-${safeName}` (131-140). That is the last `{entity_id}` segment before the wildcard, same shape as the documented `media/profile-pictures/{entity_id}/*`. `remove` uses the stored key (192-194).
- **Authenticated read of the class library is the documented wildcard.** `class-library/{entity_id}/*` plus `allow.authenticated.to(['read'])` (`storage/resource.ts` 14-16) becomes `class-library/*` for signed-in users. The group policy's extra `GetObject` on `class-library/*` (`backend.ts` 200-203) matches that, not a private-prefix grant.
- **Personal metadata is owner-only.** `Material` is `allow.owner()` with no authenticated read (`data/resource.ts` 7-18). `listAllMaterials` lists that model (`src/lib/listAll.ts` 11-25). Classmates do not get those rows from the schema.
- **Class vs personal is two models and two prefixes.** Personal: `Material` + `private/materials/{entity_id}/*`. Shared: `ClassMaterial` + `class-library/{entity_id}/*`. The page renders them as separate tables and only offers delete on personal rows (`MaterialsPage.tsx` 230-293 and 344-421).
- **Entity write is not copied onto group roles by `defineStorage`.** The workaround in `backend.ts` 185-215 exists because group members lose the authenticated role (documented group note). Object ARNs use `cognito-identity.amazonaws.com:sub` (189, 196-197), which is the same substitution Amplify uses for `{entity_id}` (`constants.js` 2).
- **`doc-snapshots/` is isolated from student prefixes** except for the list-condition bug above. Lifecycle and Lambda read are scoped to that prefix (`backend.ts` 140-151).
- **Guest access is off** for the identity pool (`backend.ts` 44-47) and storage grants no `allow.guest`.

## Suggested fixes (minimal diff preferred)

1. **Scope group `ListBucket`.** In `ownStorageStatements()` (`amplify/backend.ts` 204-207), keep the bucket ARN and add the same condition the storage policy factory uses:

```ts
conditions: {
  StringLike: {
    's3:prefix': [
      `private/materials/${identitySub}/*`,
      `private/materials/${identitySub}/`,
      'class-library/*',
      'class-library/',
    ],
  },
},
```

Do not add `rag-index/` or `doc-snapshots/` to that list. Do not switch private materials to `allow.groups().to(...)` on an `{entity_id}` path.

2. **If the class library is admin-published, stop general entity write and general owner create.** Smallest change that matches the Materials page copy:

- Add a publishers group (the ingest user must be in it).
- On `class-library/{entity_id}/*`, keep `allow.authenticated.to(['read'])` so existing `class-library/<identity>/...` keys stay readable (the token is already `*` for that rule).
- Remove `allow.entity('identity').to(['write', 'delete'])` from that path.
- Grant write/delete only with a rule whose substitution is not "every authenticated identity." A group rule on `class-library/{entity_id}/*` is also a wildcard, so it would let every publisher overwrite every publisher's keys. That is acceptable for a single ingest identity and too wide if several people are in the group. Prefer one ingest identity.
- On `ClassMaterial`, replace open `allow.owner()` create with group create/update/delete plus `allow.authenticated().to(['read'])`. Until create is group-scoped, finding 2 remains even if S3 write is removed, because Tutor and Practice read `extractedText` from Dynamo.

Leaving the storage rules as they are is coherent with the profile-picture contract. It is not coherent with "an admin runs `npm run upload:course`."

3. **Personal upload cleanup, only if you touch `MaterialsPage.tsx`.** Truncate `extractedText` before `Material.create` (the course script's 80,000-character cap is enough to stay under a 400 KB item). If create fails, `remove` the key just uploaded. On delete, ignore only a missing-object error; surface other `remove` failures and skip the Dynamo delete so the row still points at the file.
