import { defineStorage } from '@aws-amplify/backend'

/**
 * Private uploads stay per-identity.
 * class-library/ is readable by any signed-in student. This prefix is not
 * the 21-day doc-snapshots expiry. Students do not get write or delete.
 * {entity_id} stays paired with an identity rule, and it is the final path
 * segment before the wildcard. Staff publish uses the existing group-role
 * object policy in backend.ts, scoped to that caller's own prefix.
 */
export const storage = defineStorage({
  name: 'studyMaterials',
  access: (allow) => ({
    'private/materials/{entity_id}/*': [
      allow.entity('identity').to(['read', 'write', 'delete']),
    ],
    'class-library/{entity_id}/*': [
      allow.authenticated.to(['read']),
      allow.entity('identity').to(['read']),
    ],
  }),
})
