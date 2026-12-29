import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  ChartColumn,
  ClipboardCheck,
  Compass,
  Info,
  Lightbulb,
  LogOut,
  Mail,
  Menu,
  MessagesSquare,
  Presentation,
  Settings,
  Gamepad2,
  ClipboardList,
} from 'lucide-react'
import { useAuth } from '@/auth/auth-context'
import { useStudentProfile } from '@/auth/student-profile-context'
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
import { ThemeToggle } from '@/components/ThemeToggle'
import { Separator } from '@/components/ui/separator'
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { pushBreadcrumb } from '@/lib/feedbackTrail'
import { textScaleClass } from '@/lib/studentProfile'
import { currentUserIsBankReviewer, currentUserIsCohortReporter } from '@/lib/bankAccess'
import { cn } from '@/lib/utils'

const primaryNav = [
  { to: '/dashboard', label: 'Study', icon: Compass },
  { to: '/quiz', label: 'Weekly Quiz', icon: ClipboardList },
  { to: '/jeopardy', label: 'Jeopardy', icon: Gamepad2 },
  { to: '/tutor', label: 'AI Tutor', icon: MessagesSquare },
  { to: '/progress', label: 'Progress', icon: ChartColumn },
] as const

/** Labels for secondary routes so breadcrumbs stay readable after nav shrink. */
const pathLabels: Array<{ to: string; label: string }> = [
  ...primaryNav,
  { to: '/reports', label: 'Cohort reports' },
  { to: '/bank-review', label: 'Validate bank' },
  { to: '/materials', label: 'Materials' },
  { to: '/practice', label: 'Practice Test' },
  { to: '/review', label: 'Review today' },
  { to: '/flashcards', label: 'Flashcards' },
  { to: '/history', label: 'History' },
  { to: '/requests', label: 'Requests' },
  { to: '/quiz', label: 'Weekly Quiz' },
  { to: '/quiz/history', label: 'Quiz history' },
  { to: '/quiz/manage', label: 'Manage weekly quiz' },
  { to: '/settings', label: 'Settings' },
  { to: '/contact', label: 'Contact' },
  { to: '/about', label: 'About' },
  { to: '/jeopardy', label: 'Jeopardy Mode' },
  { to: '/jeopardy/host', label: 'Host Jeopardy' },
]

const studySectionPaths = [
  '/dashboard',
  '/practice',
  '/materials',
  '/flashcards',
  '/review',
] as const
const progressSectionPaths = ['/progress', '/history'] as const

function pathMatchesSection(
  pathname: string,
  roots: readonly string[],
): boolean {
  return roots.some(
    (root) => pathname === root || pathname.startsWith(`${root}/`),
  )
}

function navItemIsActive(pathname: string, to: string): boolean {
  if (to === '/jeopardy') {
    return pathname === '/jeopardy' || /^\/jeopardy\/(?!host(?:\/|$))/.test(pathname)
  }
  if (to === '/jeopardy/host') {
    return pathname === '/jeopardy/host' || pathname.startsWith('/jeopardy/host/')
  }
  if (to === '/quiz') {
    return pathname === '/quiz' || pathname.startsWith('/quiz/')
  }
  if (to === '/dashboard') return pathMatchesSection(pathname, studySectionPaths)
  if (to === '/progress')
    return pathMatchesSection(pathname, progressSectionPaths)
  return pathname === to || pathname.startsWith(`${to}/`)
}

function NavItems({
  onNavigate,
  showBankReview,
  showCohortReports,
  compact,
}: {
  onNavigate?: () => void
  showBankReview?: boolean
  showCohortReports?: boolean
  compact?: boolean
}) {
  const location = useLocation()
  const items = [
    primaryNav[0],
    ...(showCohortReports
      ? [{ to: '/reports', label: 'Cohort reports', icon: Presentation }]
      : []),
    ...(showBankReview
      ? [{ to: '/bank-review', label: 'Validate bank', icon: ClipboardCheck }]
      : []),
    ...(showBankReview
      ? [{ to: '/jeopardy/host', label: 'Host Jeopardy', icon: Gamepad2 }]
      : []),
    primaryNav[1],
    primaryNav[2],
    primaryNav[3],
    primaryNav[4],
  ]
  return (
    <nav className="flex flex-col gap-1">
      {items.map(({ to, label, icon: Icon }) => {
        const active = navItemIsActive(location.pathname, to)
        return (
          <NavLink
            key={to}
            to={to}
            end={to === '/dashboard' || to === '/progress'}
            onClick={onNavigate}
            className={cn(
              'flex min-h-12 items-center gap-2 rounded-md py-2 text-sm transition-colors',
              compact ? 'justify-center px-2' : 'px-3',
              active
                ? 'bg-muted text-foreground font-medium'
                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
            )}
            aria-current={active ? 'page' : undefined}
            title={compact ? label : undefined}
          >
            <Icon className="size-4" />
            {compact ? <span className="sr-only">{label}</span> : label}
          </NavLink>
        )
      })}
    </nav>
  )
}

export function AppShell() {
  const { user, signOut } = useAuth()
  const { preferredName, textScale } = useStudentProfile()
  const location = useLocation()
  const navigate = useNavigate()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [showBankReview, setShowBankReview] = useState(false)
  const [showCohortReports, setShowCohortReports] = useState(false)

  useEffect(() => {
    void currentUserIsBankReviewer().then(setShowBankReview)
    void currentUserIsCohortReporter().then(setShowCohortReports)
  }, [user?.userId])
  const initials = (preferredName?.[0] ?? user?.email?.[0] ?? 'U').toUpperCase()
  const jeopardyRoom =
    /^\/jeopardy\/(?!host$)[^/]+$/.test(location.pathname) ||
    /^\/jeopardy\/host\/[^/]+$/.test(location.pathname)

  useEffect(() => {
    const match = [...pathLabels]
      .reverse()
      .find(
        ({ to }) =>
          location.pathname === to || location.pathname.startsWith(`${to}/`),
      )
    pushBreadcrumb(
      match ? `Opened ${match.label}` : `Opened ${location.pathname}`,
    )
  }, [location.pathname])

  return (
    <div className="bg-background flex min-h-svh">
      <aside
        className={cn(
          'border-border hidden shrink-0 border-r md:flex md:flex-col',
          jeopardyRoom ? 'w-14' : 'w-56',
        )}
      >
        <div className={cn('px-4 py-5', jeopardyRoom && 'px-2 text-center')}>
          {!jeopardyRoom ? (
            <>
              <p className="text-sm font-semibold tracking-tight">
                AWS Cert Study Helper
              </p>
              <p className="text-muted-foreground text-xs">Study · Tutor · Progress</p>
            </>
          ) : (
            <p className="text-[10px] font-semibold tracking-tight">Study</p>
          )}
        </div>
        <Separator />
        <div className="flex-1 p-3">
          <NavItems
            showBankReview={showBankReview}
            showCohortReports={showCohortReports}
            compact={jeopardyRoom}
          />
        </div>
      </aside>

      <div
        className={cn(
          'flex min-w-0 flex-1 flex-col',
          jeopardyRoom && 'max-h-svh min-h-0',
        )}
      >
        <header className="border-border flex h-14 shrink-0 items-center justify-between gap-3 border-b px-4">
          <div className="flex items-center gap-2 md:hidden">
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger
                className="border-border inline-flex size-12 items-center justify-center rounded-md border"
                aria-label="Open navigation"
              >
                <Menu className="size-4" />
              </SheetTrigger>
              <SheetContent side="left" className="w-64 p-0">
                <SheetHeader className="px-4 py-4 text-left">
                  <SheetTitle>AWS Cert Study Helper</SheetTitle>
                </SheetHeader>
                <Separator />
                <div className="p-3">
                  <NavItems
                    showBankReview={showBankReview}
                    showCohortReports={showCohortReports}
                    onNavigate={() => setMobileOpen(false)}
                  />
                </div>
              </SheetContent>
            </Sheet>
            <span className="text-sm font-medium">Menu</span>
          </div>

          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <DropdownMenu>
              <DropdownMenuTrigger className="hover:bg-muted inline-flex items-center gap-2 rounded-md px-2 py-1.5 text-sm">
                <Avatar className="size-7">
                  <AvatarFallback>{initials}</AvatarFallback>
                </Avatar>
                <span className="hidden max-w-[12rem] truncate sm:inline">
                  {preferredName}
                </span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="font-normal">
                    <div className="flex flex-col gap-1">
                      <span className="text-sm font-medium">{preferredName}</span>
                      <span className="text-muted-foreground text-xs truncate">
                        {user?.email}
                      </span>
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => {
                      navigate('/settings')
                    }}
                  >
                    <Settings className="size-4" />
                    Settings
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => {
                      navigate('/requests')
                    }}
                  >
                    <Lightbulb className="size-4" />
                    Requests
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => {
                      navigate('/contact')
                    }}
                  >
                    <Mail className="size-4" />
                    Contact
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => {
                      navigate('/about')
                    }}
                  >
                    <Info className="size-4" />
                    About
                  </DropdownMenuItem>
                  <DropdownMenuItem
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
          </div>
        </header>

        <main
          className={cn(
            'flex-1 overflow-x-hidden overflow-y-auto p-4 md:p-6',
            jeopardyRoom &&
              'flex min-h-0 flex-col overflow-x-hidden overflow-y-auto p-2 md:p-3',
            textScaleClass(textScale),
          )}
        >
          <Outlet />
        </main>
        <footer className="border-border text-muted-foreground shrink-0 border-t px-4 py-3 text-xs">
          Study aid only — not a substitute for official AWS training or
          certification exams.{' '}
          <NavLink
            to="/about"
            className="text-foreground underline underline-offset-2"
          >
            About & copyright
          </NavLink>
        </footer>
      </div>
    </div>
  )
}
