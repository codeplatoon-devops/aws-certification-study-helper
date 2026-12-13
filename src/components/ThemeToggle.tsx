import { Moon, Sun } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ThemeContext, type ThemeContextValue, useTheme } from '@/components/theme-context'
import { Button } from '@/components/ui/button'
import {
  applyColorScheme,
  readColorScheme,
  storeColorScheme,
  type ColorScheme,
} from '@/lib/theme'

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

export function ThemeToggle({
  labeled = false,
  className,
}: {
  labeled?: boolean
  className?: string
}) {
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
      className={className}
      aria-pressed={dark}
      aria-label={label}
      title={label}
      onClick={toggle}
    >
      {dark ? <Sun /> : <Moon />}
    </Button>
  )
}
