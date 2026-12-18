import { registerSyncfusionLicense } from '@/lib/syncfusion'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Amplify } from 'aws-amplify'
import outputs from '../amplify_outputs.json'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { installGlobalErrorHandlers } from '@/lib/errorLog'
import { ThemeProvider } from '@/components/ThemeToggle'
import { applyColorScheme, readColorScheme } from '@/lib/theme'
import { sameOriginSignInUrl } from '@/lib/returnPath'
import App from './App.tsx'
import './index.css'

const oauthOrigin = import.meta.env.DEV
  ? sameOriginSignInUrl(
      window.location.href,
      outputs.auth.oauth.redirect_sign_in_uri,
    )
  : null

if (oauthOrigin) {
  window.location.replace(oauthOrigin)
} else {
  // The syncfusion import above calls registerLicense before App loads a component.
  registerSyncfusionLicense()
  Amplify.configure(outputs)
  installGlobalErrorHandlers()
  applyColorScheme(readColorScheme())

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ErrorBoundary>
        <ThemeProvider>
          <App />
        </ThemeProvider>
      </ErrorBoundary>
    </StrictMode>,
  )
}
