import { dataClient } from '@/lib/amplifyData'

function parseJson<T>(data: unknown): T {
  const value = typeof data === 'string' ? (JSON.parse(data) as unknown) : data
  return value as T
}

function throwIfErrors(errors: unknown[] | undefined, data: unknown): void {
  if (errors?.length) {
    const first = errors[0] as { message?: string } | undefined
    throw new Error(String(first?.message ?? 'Weekly quiz request failed'))
  }
  if (data == null) throw new Error('The weekly quiz response was empty.')
}

export async function weeklyQuizQuery<T>(
  name: keyof typeof dataClient.queries,
  args?: Record<string, unknown>,
): Promise<T> {
  const fn = dataClient.queries[name] as
    | ((input?: Record<string, unknown>) => Promise<{ data: unknown; errors?: unknown[] }>)
    | undefined
  if (typeof fn !== 'function') {
    throw new Error('Weekly quizzes are not available on this backend yet.')
  }
  const { data, errors } = await fn(args)
  throwIfErrors(errors, data)
  return parseJson<T>(data)
}

export async function weeklyQuizMutation<T>(
  name: keyof typeof dataClient.mutations,
  args?: Record<string, unknown>,
): Promise<T> {
  const fn = dataClient.mutations[name] as
    | ((input?: Record<string, unknown>) => Promise<{ data: unknown; errors?: unknown[] }>)
    | undefined
  if (typeof fn !== 'function') {
    throw new Error('Weekly quizzes are not available on this backend yet.')
  }
  const { data, errors } = await fn(args)
  throwIfErrors(errors, data)
  return parseJson<T>(data)
}
