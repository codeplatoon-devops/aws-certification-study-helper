import { registerLicense } from '@syncfusion/ej2-base'

/**
 * Register the Syncfusion Community license before any component renders.
 * Syncfusion validates the key when a component is created, so this module
 * calls registerLicense as soon as it is imported. The key is
 * VITE_SYNCFUSION_LICENSE, set for the Vite build and never committed.
 */
export function registerSyncfusionLicense() {
  const key = import.meta.env.VITE_SYNCFUSION_LICENSE
  if (typeof key === 'string' && key.trim()) {
    registerLicense(key.trim())
    return true
  }
  const message =
    'VITE_SYNCFUSION_LICENSE is not set: Syncfusion components will show a trial banner. ' +
    'Set it before npm run build. The hosted site inlines the key at build time.'
  if (import.meta.env.DEV) {
    console.warn(message)
  } else {
    console.error(message)
  }
  return false
}

registerSyncfusionLicense()
