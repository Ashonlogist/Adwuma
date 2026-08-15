import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { useAuth } from '@/hooks/use-auth'
import * as db from '@/lib/db'
import type { MonetizationMode, Subscription } from '@/lib/types'

export const TRIAL_DAYS = 7

export type MonetizationContextValue = {
  mode: MonetizationMode
  subscription: Subscription | null
  loading: boolean
  trialEndsAt: string | null
  trialActive: boolean
  isPremium: boolean
  isSupporting: boolean
  support: () => Promise<void>
  refresh: () => Promise<void>
}

const MonetizationContext = createContext<MonetizationContextValue | null>(null)

/**
 * Central monetization state. `isPremium` is what gates features:
 * - free / donation  -> everything open
 * - freemium / paywall -> open only during the 7-day trial or while an
 *   active subscription exists.
 */
export function MonetizationProvider({ children }: { children: ReactNode }) {
  const { createdAt } = useAuth()
  const [mode, setMode] = useState<MonetizationMode>('donation')
  const [subscription, setSubscription] = useState<Subscription | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    try {
      const [config, sub] = await Promise.all([db.getSiteConfig(), db.mySubscription()])
      setMode(config.monetization_mode)
      setSubscription(sub)
    } catch {
      // keep defaults; gating falls back to the permissive end
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const trialEndsAt = useMemo(() => {
    if (!createdAt) return null
    const end = new Date(createdAt)
    end.setDate(end.getDate() + TRIAL_DAYS)
    return end.toISOString()
  }, [createdAt])

  const trialActive = useMemo(
    () => Boolean(trialEndsAt && new Date(trialEndsAt).getTime() > Date.now()),
    [trialEndsAt],
  )

  const subscribed = subscription?.status === 'active' && Boolean(
    subscription.renews_at && new Date(subscription.renews_at).getTime() > Date.now(),
  )

  const isPremium = useMemo(() => {
    if (mode === 'free' || mode === 'donation') return true
    return trialActive || subscribed
  }, [mode, trialActive, subscribed])

  const support = useCallback(async () => {
    await db.startSubscription()
    await load()
  }, [load])

  const value = useMemo(
    () => ({
      mode,
      subscription,
      loading,
      trialEndsAt,
      trialActive,
      isPremium,
      isSupporting: subscribed,
      support,
      refresh: load,
    }),
    [mode, subscription, loading, trialEndsAt, trialActive, isPremium, subscribed, support, load],
  )

  return <MonetizationContext.Provider value={value}>{children}</MonetizationContext.Provider>
}

export function useMonetization(): MonetizationContextValue {
  const ctx = useContext(MonetizationContext)
  if (!ctx) throw new Error('useMonetization must be used within MonetizationProvider')
  return ctx
}
