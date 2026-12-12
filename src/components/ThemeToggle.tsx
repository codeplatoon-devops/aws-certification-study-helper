import { Moon, Sun } from 'lucide-react'
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { Button } from '@/components/ui/button'
import {
  applyColorScheme,
  readColorScheme,
  storeColorScheme,
  type ColorScheme,
} from '@/lib/theme'

type ThemeContextValue = {
  scheme: ColorScheme
  toggle: () => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [scheme, setScheme] = useState<ColorScheme>(() => readColorScheme())

  useEffect(() => {
    applyColorScheme(scheme)
  }, [scheme])

  const value = useMemo<ThemeContextValue>(
    () => ({
      scheme,
      toggle() {
        setScheme((current) => {
          const next = current === 'dark' ? 'light' : 'dark'
          storeColorScheme(next)
          return next
        })
      },
    }),
    [scheme],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const value = useContext(ThemeContext)
  if (!value) throw new Error('useTheme must be used within ThemeProvider')
  return value
}

export function ThemeToggle({ labeled = false }: { labeled?: boolean }) {
  const { scheme, toggle } = useTheme()
  const dark = scheme === 'dark'
  const label = dark ? 'Switch to light theme' : 'Switch to dark theme'

  if (labeled) {
    return (
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium">Color scheme</p>
          <p className="text-muted-foreground text-xs">
            {dark ? 'Dark' : 'Light'}
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          aria-label={label}
          onClick={toggle}
        >
          {dark ? <Sun /> : <Moon />}
          {dark ? 'Light' : 'Dark'}
        </Button>
      </div>
    )
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      aria-pressed={dark}
      aria-label={label}
      title={label}
      onClick={toggle}
    >
      {dark ? <Sun /> : <Moon />}
    </Button>
  )
}
