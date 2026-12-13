import { registerLicense } from '@syncfusion/ej2-base'

/**
 * Register the Syncfusion Community license once at app startup, before any
 * component renders. The key comes from `VITE_SYNCFUSION_LICENSE` (local `.env`,
 * or the Amplify Hosting environment for deployed builds), never from source.
 */
export function registerSyncfusionLicense() {
  const key = import.meta.env.VITE_SYNCFUSION_LICENSE
  if (typeof key === 'string' && key.trim()) {
    registerLicense(key.trim())
    return
  }
  const message =
    'VITE_SYNCFUSION_LICENSE is not set: Syncfusion components will show a license banner. ' +
    'Set it in .env.local for local dev and in Amplify Hosting for deployed builds.'
  if (import.meta.env.DEV) {
    console.warn(message)
  } else {
    console.error(message)
  }
}
