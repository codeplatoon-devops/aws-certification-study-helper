import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import {
  DEFAULT_LICENSE_FILE,
  allowMissingSyncfusionLicense,
  loadLicenseFile,
  resolveSyncfusionLicense,
} from './scripts/lib/syncfusionLicense.mjs'

const rootDir = path.dirname(fileURLToPath(import.meta.url))

function applySyncfusionLicense(): Plugin {
  return {
    name: 'apply-syncfusion-license',
    config() {
      const envFile = path.resolve(rootDir, '.env.local')
      const licenseFile =
        process.env.SYNCFUSION_LICENSE_FILE?.trim() || DEFAULT_LICENSE_FILE
      const resolved = resolveSyncfusionLicense({
        env: process.env,
        envFileText: existsSync(envFile) ? readFileSync(envFile, 'utf8') : '',
        licenseFileText: loadLicenseFile(licenseFile),
      })
      if (resolved.key) {
        process.env.VITE_SYNCFUSION_LICENSE = resolved.key
        return
      }
      if (allowMissingSyncfusionLicense()) return
      throw new Error(
        'VITE_SYNCFUSION_LICENSE is empty. Set it in the environment, .env.local, or ' +
          `${licenseFile}. Without it, Syncfusion Grid, Chart, and Chat show a trial banner.`,
      )
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [applySyncfusionLicense(), react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(rootDir, './src'),
    },
    dedupe: ['@syncfusion/ej2-base'],
  },
  optimizeDeps: {
    include: [
      '@syncfusion/ej2-base',
      '@syncfusion/ej2-react-charts',
      '@syncfusion/ej2-react-grids',
      '@syncfusion/ej2-react-interactive-chat',
    ],
  },
})
