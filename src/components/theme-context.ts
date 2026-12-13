import { createContext, useContext } from 'react'
import type { ColorScheme } from '@/lib/theme'

export type ThemeContextValue = {
  scheme: ColorScheme
  toggle: () => void
}

export const ThemeContext = createContext<ThemeContextValue | null>(null)

export function useTheme() {
  const value = useContext(ThemeContext)
  if (!value) throw new Error('useTheme must be used within ThemeProvider')
  return value
}
