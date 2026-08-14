import { lazy, Suspense, type ReactNode } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from '@/hooks/use-auth'
import { AppStateProvider, useAppState } from '@/hooks/use-app-state'
import { MonetizationProvider } from '@/hooks/use-monetization'
import { AppShell } from '@/components/layout/app-shell'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Loader2 } from 'lucide-react'

const AuthPage = lazy(() =>
  import('@/pages/auth-page').then((m) => ({ default: m.AuthPage })),
)
const LandingPage = lazy(() =>
  import('@/pages/landing-page').then((m) => ({ default: m.LandingPage })),
)
const DashboardPage = lazy(() =>
  import('@/pages/dashboard-page').then((m) => ({ default: m.DashboardPage })),
)
const JobsPage = lazy(() =>
  import('@/pages/jobs-page').then((m) => ({ default: m.JobsPage })),
)
const JobDraftPage = lazy(() =>
  import('@/pages/job-draft-page').then((m) => ({ default: m.JobDraftPage })),
)
const QueuePage = lazy(() =>
  import('@/pages/queue-page').then((m) => ({ default: m.QueuePage })),
)
const ApplicationsPage = lazy(() =>
  import('@/pages/applications-page').then((m) => ({ default: m.ApplicationsPage })),
)
const TargetsPage = lazy(() =>
  import('@/pages/targets-page').then((m) => ({ default: m.TargetsPage })),
)
const ProfilePage = lazy(() =>
  import('@/pages/profile-page').then((m) => ({ default: m.ProfilePage })),
)
const SettingsPage = lazy(() =>
  import('@/pages/settings-page').then((m) => ({ default: m.SettingsPage })),
)

function RootRedirect() {
  const { loaded, hasProfile } = useAppState()
  if (!loaded) return null
  return <Navigate to={hasProfile ? '/dashboard' : '/profile'} replace />
}

/** Public home: signed-in users go straight to the app, visitors see the landing page. */
function HomeRoute() {
  const { userId, loading, isDemo } = useAuth()
  if (loading) return <PageLoader />
  if (isDemo || userId) return <RootRedirect />
  return <LandingPage />
}

function PageLoader() {
  return (
    <div className="flex justify-center py-24 text-muted-foreground">
      <Loader2 className="size-6 animate-spin" />
    </div>
  )
}

/** Guards the app shell: unsigned-up visitors are sent to the public home page. */
function RequireAuth({ children }: { children: ReactNode }) {
  const { userId, loading, isDemo } = useAuth()
  if (loading) return <PageLoader />
  if (!isDemo && !userId) return <Navigate to="/" replace />
  return <>{children}</>
}

export default function App() {
  return (
    <TooltipProvider>
      <AuthProvider>
        <AppStateProvider>
          <MonetizationProvider>
            <Suspense fallback={<PageLoader />}>
              <Routes>
                <Route path="/" element={<HomeRoute />} />
                <Route path="/auth" element={<AuthPage />} />
                <Route
                  element={
                    <RequireAuth>
                      <AppShell />
                    </RequireAuth>
                  }
                >
                  <Route path="/dashboard" element={<DashboardPage />} />
                  <Route path="/jobs" element={<JobsPage />} />
                  <Route path="/jobs/:jobId/draft" element={<JobDraftPage />} />
                  <Route path="/queue" element={<QueuePage />} />
                  <Route path="/applications" element={<ApplicationsPage />} />
                  <Route path="/targets" element={<TargetsPage />} />
                  <Route path="/profile" element={<ProfilePage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
              </Routes>
            </Suspense>
            <Toaster position="top-right" />
          </MonetizationProvider>
        </AppStateProvider>
      </AuthProvider>
    </TooltipProvider>
  )
}
