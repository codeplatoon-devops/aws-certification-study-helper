import { useEffect, useMemo, useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import {
  Bell,
  BookOpen,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  X,
} from 'lucide-react'
import { useAuth } from '@/auth/auth-context'
import { useStudentProfile } from '@/auth/student-profile-context'
import { ReportsContext, type ReportsContextValue } from '@/components/layout/reports-context'
import { ThemeToggle } from '@/components/ThemeToggle'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { dataClient } from '@/lib/amplifyData'
import { cn } from '@/lib/utils'
import { buildCohortReport, type CohortReport } from '../../../shared/cohortReport.ts'

type PreviewMode = 'empty' | 'error' | 'sample'

/** Dev-server only. Production builds drop the route that uses this. */
function previewMode(): PreviewMode | null {
  if (!import.meta.env.DEV) return null
  const match = window.location.pathname.match(/^\/reports\/preview\/(empty|error|sample)\/?$/)
  if (match?.[1] === 'empty' || match?.[1] === 'error' || match?.[1] === 'sample') {
    return match[1]
  }
  return null
}

function sampleReport(): CohortReport {
  const now = new Date('2026-12-12T15:00:00.000Z')
  const iso = (daysAgo: number) => new Date(now.getTime() - daysAgo * 86400000).toISOString()
  return buildCohortReport(
    [
      {
        owner: 'ada',
        scorePercent: 92,
        scope: 'CLF-C02 Domain 1: Cloud Concepts.',
        topicsJson: '["CLF-C02"]',
        completedAt: iso(1),
        questionResults: [
          { id: 'clf:sample:1', correct: true },
          { id: 'clf:sample:2', correct: true },
        ],
      },
      {
        owner: 'ada',
        scorePercent: 80,
        scope: 'CLF-C02 Domain 2: Security and Compliance.',
        topicsJson: '["CLF-C02"]',
        completedAt: iso(8),
        questionResults: [
          { id: 'clf:sample:3', correct: true },
          { id: 'clf:sample:4', correct: false },
        ],
      },
      {
        owner: 'grace',
        scorePercent: 55,
        scope: 'AIF-C01 Domain 3: Applications of Foundation Models.',
        topicsJson: '["AIF-C01"]',
        completedAt: iso(2),
        questionResults: [
          { id: 'aif:sample:1', correct: false },
          { id: 'aif:sample:2', correct: true },
        ],
      },
      {
        owner: 'linus',
        scorePercent: 88,
        scope: 'CLF-C02 Domain 4: Billing, Pricing, and Support.',
        topicsJson: '["CLF-C02"]',
        completedAt: iso(20),
        questionResults: [
          { id: 'clf:sample:5', correct: true },
          { id: 'clf:sample:6', correct: false },
        ],
      },
    ],
    [
      { owner: 'ada', preferredName: 'Ada', updatedAt: iso(3) },
      { owner: 'grace', preferredName: 'Grace', updatedAt: iso(3) },
      { owner: 'linus', preferredName: 'Linus', updatedAt: iso(3) },
      { owner: 'quiet', preferredName: 'Quiet Student', updatedAt: iso(1) },
    ],
    now,
    {},
    [
      { id: 'clf:sample:1', cert: 'clf', domainNumber: 1 },
      { id: 'clf:sample:2', cert: 'clf', domainNumber: 1 },
      { id: 'clf:sample:3', cert: 'clf', domainNumber: 2 },
      { id: 'clf:sample:4', cert: 'clf', domainNumber: 2 },
      { id: 'aif:sample:1', cert: 'aif', domainNumber: 3 },
      { id: 'aif:sample:2', cert: 'aif', domainNumber: 3 },
      { id: 'clf:sample:5', cert: 'clf', domainNumber: 4 },
      { id: 'clf:sample:6', cert: 'clf', domainNumber: 4 },
    ],
  )
}

const SIDEBAR_KEY = 'cohort-reports-sidebar'

function readReport(data: unknown): CohortReport {
  const value = typeof data === 'string' ? JSON.parse(data) : data
  if (!value || typeof value !== 'object' || !('students' in value)) {
    throw new Error('The cohort report was empty.')
  }
  return value as CohortReport
}

function navClass(active: boolean, collapsed: boolean) {
  return cn(
    'relative flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
    collapsed && 'justify-center px-0',
    active
      ? 'bg-brand-muted text-accent-foreground shadow-[inset_3px_0_0_0] shadow-primary dark:bg-brand-muted dark:text-brand-muted-foreground dark:shadow-primary'
      : 'text-slate-600 hover:bg-white/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white',
  )
}

function SideLinks({
  collapsed,
  onNavigate,
}: {
  collapsed: boolean
  onNavigate?: () => void
}) {
  const overview = (
    <NavLink
      to="/reports"
      onClick={onNavigate}
      className={({ isActive }) => navClass(isActive, collapsed)}
      aria-label="Overview"
    >
      <LayoutDashboard className="size-5 shrink-0" />
      <span className={cn(collapsed && 'sr-only')}>Overview</span>
    </NavLink>
  )
  const study = (
    <Link
      to="/dashboard"
      onClick={onNavigate}
      className={navClass(false, collapsed)}
      aria-label="Study app"
    >
      <BookOpen className="size-5 shrink-0" />
      <span className={cn(collapsed && 'sr-only')}>Study app</span>
    </Link>
  )

  if (!collapsed) {
    return (
      <nav className="flex flex-col gap-1">
        {overview}
        {study}
      </nav>
    )
  }

  return (
    <nav className="flex flex-col gap-1">
      <Tooltip>
        <TooltipTrigger render={overview} />
        <TooltipContent>Overview</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger render={study} />
        <TooltipContent>Study app</TooltipContent>
      </Tooltip>
    </nav>
  )
}

export function ReportsShell() {
  const { user, signOut } = useAuth()
  const { preferredName } = useStudentProfile()
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === '1'
    } catch {
      return false
    }
  })
  const [mobileOpen, setMobileOpen] = useState(false)
  const preview = previewMode()
  const [report, setReport] = useState<CohortReport | null>(() => {
    if (preview === 'sample') return sampleReport()
    if (preview === 'empty') return buildCohortReport([], [])
    return null
  })
  const [loading, setLoading] = useState(preview == null)
  const [error, setError] = useState<string | null>(
    preview === 'error' ? 'Preview: the cohort report could not be loaded.' : null,
  )
  const [query, setQuery] = useState('')
  const [selectedOwnerKey, setSelectedOwnerKey] = useState<string | null>(null)
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    if (preview) return
    let cancelled = false
    ;(async () => {
      try {
        const { data, errors } = await dataClient.queries.cohortProgressReport()
        if (errors?.length) {
          throw new Error(errors.map((item) => item.message).join(' '))
        }
        const next = readReport(data)
        if (!cancelled) {
          setReport(next)
          setError(null)
        }
      } catch (err) {
        if (!cancelled) {
          setReport(null)
          setError(err instanceof Error ? err.message : 'Could not load the cohort report')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [preview, reloadToken])

  const initials = (preferredName?.[0] ?? user?.email?.[0] ?? 'U').toUpperCase()
  const needsSupport = report?.students.filter((student) => student.needsSupport) ?? []

  const value = useMemo<ReportsContextValue>(
    () => ({
      report,
      loading,
      error,
      query,
      setQuery,
      selectedOwnerKey,
      setSelectedOwnerKey,
      reload: () => {
        if (preview === 'error') {
          setReport(null)
          setError('Preview: the cohort report could not be loaded.')
          setLoading(false)
          return
        }
        if (preview) return
        setLoading(true)
        setReloadToken((token) => token + 1)
      },
    }),
    [report, loading, error, query, selectedOwnerKey, preview],
  )

  function toggleCollapsed() {
    setCollapsed((current) => {
      const next = !current
      try {
        localStorage.setItem(SIDEBAR_KEY, next ? '1' : '0')
      } catch {
        // The width still updates for this visit.
      }
      return next
    })
  }

  return (
    <TooltipProvider>
      <ReportsContext.Provider value={value}>
        <div className="font-reports flex h-svh overflow-hidden bg-[#F8FAFC] text-slate-900 dark:bg-background dark:text-foreground">
          <aside
            className={cn(
              'hidden shrink-0 flex-col border-r border-primary/15 bg-brand-muted/80 transition-[width] duration-200 ease-out md:flex dark:border-primary/25 dark:bg-brand-muted',
              collapsed ? 'w-[4.5rem]' : 'w-64',
            )}
          >
            <div className={cn('px-4 py-5', collapsed && 'px-2 text-center')}>
              <p className="text-sm font-semibold tracking-tight">
                {collapsed ? 'CR' : 'Cohort reports'}
              </p>
              {collapsed ? null : (
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Scores for Foxtrot
                </p>
              )}
            </div>
            <div className="flex-1 px-3">
              <SideLinks collapsed={collapsed} />
            </div>
            <div className="p-3">
              <button
                type="button"
                onClick={toggleCollapsed}
                aria-pressed={collapsed}
                aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl text-sm text-slate-600 transition-colors duration-200 hover:bg-white/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-slate-300 dark:hover:bg-white/10"
              >
                {collapsed ? (
                  <PanelLeftOpen className="size-5" />
                ) : (
                  <>
                    <PanelLeftClose className="size-5" />
                    Collapse
                  </>
                )}
              </button>
            </div>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col">
            <div className="px-6 pt-4 lg:px-8 lg:pt-6">
              <header className="flex items-center gap-3 rounded-2xl border border-white/80 bg-white/80 px-3 py-2 shadow-[0_8px_30px_rgba(15,23,42,0.06)] backdrop-blur-md transition-colors duration-200 dark:border-white/10 dark:bg-slate-950/70">
                <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                  <SheetTrigger
                    className="inline-flex size-11 items-center justify-center rounded-xl border border-slate-200 md:hidden dark:border-white/15"
                    aria-label="Open navigation"
                  >
                    <Menu className="size-5" />
                  </SheetTrigger>
                  <SheetContent side="left" className="w-72 p-0">
                    <SheetHeader className="px-4 py-4 text-left">
                      <SheetTitle>Cohort reports</SheetTitle>
                    </SheetHeader>
                    <div className="px-3 pb-4">
                      <SideLinks
                        collapsed={false}
                        onNavigate={() => setMobileOpen(false)}
                      />
                    </div>
                  </SheetContent>
                </Sheet>

                <div className="hidden items-center gap-3 sm:flex">
                  <span className="flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                    <GraduationCap className="size-5" aria-hidden />
                  </span>
                  <span className="leading-tight">
                    <span className="block text-sm font-semibold">AWS Cert Study</span>
                    <span className="block text-xs text-slate-600 dark:text-slate-300">
                      Cohort reports
                    </span>
                  </span>
                </div>

                <label className="relative min-w-0 flex-1">
                  <span className="sr-only">Search students</span>
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-500"
                    aria-hidden
                  />
                  <Input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search students"
                    className="h-11 rounded-xl pr-11 pl-10"
                  />
                  {query ? (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      aria-label="Clear search"
                      className="absolute top-1/2 right-1 flex size-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:hover:bg-white/10"
                    >
                      <X className="size-4" />
                    </button>
                  ) : null}
                </label>

                <DropdownMenu>
                  <DropdownMenuTrigger
                    className="relative inline-flex size-11 items-center justify-center rounded-xl text-slate-700 transition-colors duration-200 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-slate-200 dark:hover:bg-white/10"
                    aria-label={
                      needsSupport.length
                        ? `${needsSupport.length} students need support`
                        : 'Notifications'
                    }
                  >
                    <Bell className="size-5" />
                    {needsSupport.length > 0 ? (
                      <span className="absolute top-1.5 right-1.5 flex min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-semibold text-white">
                        {needsSupport.length > 9 ? '9+' : needsSupport.length}
                      </span>
                    ) : null}
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-80">
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>Needs support</DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      {needsSupport.length === 0 ? (
                        <DropdownMenuItem className="min-h-11" disabled>
                          No students need support.
                        </DropdownMenuItem>
                      ) : (
                        needsSupport.slice(0, 8).map((student) => (
                          <DropdownMenuItem
                            key={student.ownerKey}
                            className="min-h-11"
                            onClick={() => setQuery(student.displayName)}
                          >
                            <span className="flex min-w-0 flex-col">
                              <span className="truncate">{student.displayName}</span>
                              <span className="text-muted-foreground text-xs">
                                {student.supportReason === 'low_score'
                                  ? 'Average under 70%'
                                  : student.supportReason === 'inactive'
                                    ? 'No attempt in 14 days'
                                    : 'Low score and quiet 14 days'}
                              </span>
                            </span>
                          </DropdownMenuItem>
                        ))
                      )}
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>

                <ThemeToggle className="size-11 rounded-xl" />

                <DropdownMenu>
                  <DropdownMenuTrigger
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl px-1.5 transition-colors duration-200 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:hover:bg-white/10"
                    aria-label="Account menu"
                  >
                    <Avatar className="size-9">
                      <AvatarFallback>{initials}</AvatarFallback>
                    </Avatar>
                    <span className="hidden max-w-[10rem] truncate text-sm font-medium lg:inline">
                      {preferredName}
                    </span>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuGroup>
                      <DropdownMenuLabel className="font-normal">
                        <span className="flex flex-col gap-1">
                          <span className="text-sm font-medium">{preferredName}</span>
                          <span className="text-muted-foreground truncate text-xs">
                            {user?.email}
                          </span>
                        </span>
                      </DropdownMenuLabel>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem className="min-h-11" render={<Link to="/dashboard" />}>
                        <BookOpen className="size-4" />
                        Study app
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        className="min-h-11"
                        onClick={() => {
                          void signOut()
                        }}
                      >
                        <LogOut className="size-4" />
                        Sign out
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              </header>
            </div>

            <main className="min-h-0 flex-1 overflow-auto px-6 py-6 lg:px-8 lg:py-8">
              <Outlet />
            </main>
          </div>
        </div>
      </ReportsContext.Provider>
    </TooltipProvider>
  )
}
