import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import {
  BarChart3,
  Briefcase,
  ClipboardList,
  Inbox,
  Settings,
  Target,
  User,
  Wrench,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuth } from '@/hooks/use-auth'
import { useAppState } from '@/hooks/use-app-state'
import { SponsoredAd } from '@/components/sponsored-ad'
import { useEffect, useState } from 'react'
import * as db from '@/lib/db'
import type { Ad } from '@/lib/types'

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: BarChart3 },
  { to: '/jobs', label: 'Job Feed', icon: Briefcase },
  { to: '/queue', label: 'Review & Send', icon: Inbox },
  { to: '/applications', label: 'Tracker', icon: ClipboardList },
  { to: '/targets', label: 'Target Companies', icon: Target },
  { to: '/profile', label: 'My Profile', icon: User },
  { to: '/settings', label: 'Settings', icon: Settings },
]

export function AppShell() {
  const { isDemo, email, signOut, resetDemo } = useAuth()
  const { hasProfile } = useAppState()
  const location = useLocation()
  const inAuth = location.pathname.startsWith('/auth')
  const [sidebarAds, setSidebarAds] = useState<Ad[]>([])

  useEffect(() => {
    let alive = true
    db
      .listAds('sidebar')
      .then((ads) => {
        if (alive) setSidebarAds(ads)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  if (inAuth) return <Outlet />

  return (
    <div className="min-h-screen bg-background">
      <div className="flex">
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r bg-card lg:flex">
          <div className="flex h-16 items-center gap-2 border-b px-5">
            <div className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Wrench className="size-4" />
            </div>
            <div>
              <p className="text-sm font-semibold leading-tight">Adwuma</p>
              <p className="text-[11px] leading-tight text-muted-foreground">Job outreach, manual by design</p>
            </div>
          </div>
          <nav className="flex-1 space-y-1 p-3">
            {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-accent text-accent-foreground'
                      : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                  )
                }
              >
                <Icon className="size-4" />
                {label}
                {label === 'My Profile' && !hasProfile && (
                  <span className="ml-auto size-2 rounded-full bg-amber-500" />
                )}
              </NavLink>
            ))}
          </nav>
          {sidebarAds[0] && (
            <div className="px-3 pb-3">
              <SponsoredAd ad={sidebarAds[0]} variant="banner" />
            </div>
          )}
          <div className="border-t p-3">
            <div className="rounded-md bg-muted p-3 text-xs text-muted-foreground">
              <p className="truncate font-medium text-foreground">{email}</p>
              <div className="mt-1 flex items-center justify-between">
                <span className="rounded-full bg-background px-2 py-0.5 text-[10px] uppercase tracking-wide">
                  {isDemo ? 'demo mode' : 'live'}
                </span>
                <button
                  onClick={isDemo ? resetDemo : () => void signOut()}
                  className="text-muted-foreground underline-offset-2 hover:underline"
                >
                  {isDemo ? 'Reset demo' : 'Sign out'}
                </button>
              </div>
            </div>
          </div>
        </aside>

        <main className="flex-1 lg:pl-64">
          <div className="mx-auto w-full max-w-6xl px-4 pb-24 pt-6 sm:px-6 lg:pb-10">
            <Outlet />
          </div>
        </main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-30 border-t bg-card lg:hidden">
        <div className="grid grid-cols-5">
          {NAV_ITEMS.filter((n) => !['Target Companies', 'Settings', 'My Profile'].includes(n.label)).map(
            ({ to, label, icon: Icon }) => (
              <Link
                key={to}
                to={to}
                className="flex flex-col items-center gap-0.5 py-2 text-[10px] text-muted-foreground"
              >
                <Icon className="size-5" />
                {label}
              </Link>
            ),
          )}
          <Link to="/settings" className="flex flex-col items-center gap-0.5 py-2 text-[10px] text-muted-foreground">
            <Settings className="size-5" />
            More
          </Link>
        </div>
      </nav>
    </div>
  )
}
