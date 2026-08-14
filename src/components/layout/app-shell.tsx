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
import { toast } from 'sonner'
import { useAuth } from '@/hooks/use-auth'
import { useAppState } from '@/hooks/use-app-state'
import { useMonetization } from '@/hooks/use-monetization'
import { SponsoredAd } from '@/components/sponsored-ad'
import { SubscribePanel } from '@/components/subscribe-panel'
import { BadgeCheck, X } from 'lucide-react'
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
  const { mode, isPremium, isSupporting, loading: monetizationLoading, support } = useMonetization()
  const location = useLocation()
  const inAuth = location.pathname.startsWith('/auth')
  const [sidebarAds, setSidebarAds] = useState<Ad[]>([])
  const [dismissedSupport, setDismissedSupport] = useState(false)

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

  // Full paywall: nothing renders until premium.
  if (mode === 'paywall' && !monetizationLoading && !isPremium) {
    return <SubscribePanel variant="paywall" />
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="flex">
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r bg-card lg:flex">
          <div className="flex h-16 items-center gap-2 border-b px-5">
            <div className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Wrench className="size-4" />
            </div>
            <div>
              <p className="text-sm font-semibold leading-tight">Adwuma Wura</p>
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
                <span className="inline-flex items-center gap-1">
                  <span className="rounded-full bg-background px-2 py-0.5 text-[10px] uppercase tracking-wide">
                    {isDemo ? 'demo mode' : 'live'}
                  </span>
                  {isSupporting && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-600">
                      <BadgeCheck className="size-3" /> Supporter
                    </span>
                  )}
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
            {mode === 'donation' && !isSupporting && !dismissedSupport && (
              <div className="mb-4 flex items-start justify-between gap-3 rounded-lg border bg-card p-3 shadow-sm">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">Adwuma Wura is free — but every month costs real money to run.</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Support it with GHS 5/month (MoMo or card), completely optional.
                  </p>
                </div>
                <button
                  onClick={() =>
                    void support().catch((err) => {
                      toast.error(err instanceof Error ? err.message : 'Could not start checkout')
                    })
                  }
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                >
                  <BadgeCheck className="size-3.5" /> Support Adwuma Wura
                </button>
                <button
                  onClick={() => setDismissedSupport(true)}
                  className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted"
                  aria-label="Dismiss"
                >
                  <X className="size-4" />
                </button>
              </div>
            )}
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
