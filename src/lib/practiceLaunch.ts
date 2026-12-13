/** Search params that should leave the validated-bank default. */
export function launchFromSearch(params: URLSearchParams): {
  questionSource: 'generate' | null
  practiceMode: null
} {
  if (params.get('mode') === 'scenario') {
    return { questionSource: 'generate', practiceMode: null }
  }
  return { questionSource: null, practiceMode: null }
}
