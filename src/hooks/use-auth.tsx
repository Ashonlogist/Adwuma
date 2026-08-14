// Authentication. In demo mode there is a single implicit user. In supabase
// mode we use Supabase Auth (email + password, with magic-link sign-in).

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { getSupabase } from '@/lib/supabase'
import { mode } from '@/lib/env'
import { demoOwnerId } from '@/lib/mock-data'

type AuthContextValue = {
  userId: string | null
  email: string | null
  createdAt: string | null
  loading: boolean
  isDemo: boolean
  signIn: (email: string, password: string) => Promise<void>
  signUp: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  resetDemo: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [userId, setUserId] = useState<string | null>(null)
  const [email, setEmail] = useState<string | null>(null)
  const [createdAt, setCreatedAt] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const isDemo = mode() === 'demo'

  useEffect(() => {
    let active = true
    async function bootstrap() {
      const sb = getSupabase()
      if (!sb || isDemo) {
        if (active) {
          setUserId(demoOwnerId)
          setEmail('demo@adwuma.local')
          setCreatedAt(new Date().toISOString())
          setLoading(false)
        }
        return
      }
      const { data } = await sb.auth.getSession()
      if (active) {
        setUserId(data.session?.user.id ?? null)
        setEmail(data.session?.user.email ?? null)
        setCreatedAt(data.session?.user.created_at ?? null)
        setLoading(false)
      }
      const { data: sub } = sb.auth.onAuthStateChange((_event, session) => {
        if (active) {
          setUserId(session?.user.id ?? null)
          setEmail(session?.user.email ?? null)
          setCreatedAt(session?.user.created_at ?? null)
        }
      })
      return () => {
        active = false
        sub.subscription.unsubscribe()
      }
    }
    bootstrap()
  }, [isDemo])

  const signIn = useCallback(async (email: string, password: string) => {
    const sb = getSupabase()
    if (!sb) throw new Error('Supabase is not configured')
    const { error } = await sb.auth.signInWithPassword({ email, password })
    if (error) throw new Error(error.message)
  }, [])

  const signUp = useCallback(async (email: string, password: string) => {
    const sb = getSupabase()
    if (!sb) throw new Error('Supabase is not configured')
    const { error } = await sb.auth.signUp({ email, password })
    if (error) throw new Error(error.message)
  }, [])

  const signOut = useCallback(async () => {
    const sb = getSupabase()
    if (sb) await sb.auth.signOut()
    setUserId(null)
    setEmail(null)
    setCreatedAt(null)
  }, [])

  const value = useMemo(
    () => ({
      userId,
      email,
      createdAt,
      loading,
      isDemo,
      signIn,
      signUp,
      signOut,
      resetDemo: () => {
        localStorage.removeItem('adwuma:demo:data:v1')
        window.location.reload()
      },
    }),
    [userId, email, createdAt, loading, isDemo, signIn, signUp, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
