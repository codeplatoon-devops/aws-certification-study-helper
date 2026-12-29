import { defineStorage } from '@aws-amplify/backend'
import { weeklyQuiz } from '../functions/weekly-quiz/resource'
import { weeklyQuizGenerate } from '../functions/weekly-quiz-generate/resource'
import { xaiStudy } from '../functions/xai-study/resource'

/**
 * Private uploads stay per-identity.
 * class-library/ is readable by any signed-in student. This prefix is not
 * the 21-day doc-snapshots expiry. Students do not get write or delete.
 * {entity_id} stays paired with an identity rule, and it is the final path
 * segment before the wildcard.
 *
 * Group roles replace the authenticated role, so staff own-folder access is
 * granted in backend.ts. allow.groups cannot keep {entity_id} caller-scoped.
 * rag-index/ and doc-snapshots/ are Lambda-only; no Cognito identity can read
 * or write those prefixes.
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
    'rag-index/*': [allow.resource(xaiStudy).to(['read'])],
    'doc-snapshots/*': [allow.resource(xaiStudy).to(['read'])],
    'weekly-quiz-curriculum/*': [
      allow.resource(weeklyQuiz).to(['read']),
      allow.resource(weeklyQuizGenerate).to(['read']),
    ],
  }),
})
