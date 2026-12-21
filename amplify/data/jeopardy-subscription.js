import { extensions, util } from '@aws-appsync/utils'

export function request() {
  return { payload: null }
}

export function response(ctx) {
  const sessionId = ctx.arguments?.sessionId
  if (sessionId) {
    extensions.setSubscriptionFilter(
      util.transform.toSubscriptionFilter({
        sessionId: { eq: sessionId },
      }),
    )
  }
  return ctx.result
}