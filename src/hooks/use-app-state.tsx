// Shared app state: the candidate profile and app config, loaded once and
// refreshed on demand so every screen reads from the same source of truth.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import * as db from '@/lib/db'
import type { AppConfig, CandidateProfile } from '@/lib/types'

type AppStateValue = {
  profile: CandidateProfile | null
  config: AppConfig | null
  loaded: boolean
  hasProfile: boolean
  refresh: () => Promise<void>
}

const AppStateContext = createContext<AppStateValue | null>(null)

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<CandidateProfile | null>(null)
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [loaded, setLoaded] = useState(false)

  const refresh = useCallback(async () => {
    try {
      const [p, c] = await Promise.all([db.getProfile(), db.getAppConfig()])
      setProfile(p)
      setConfig(c)
    } catch (err) {
      console.error('Failed to load app state', err)
    } finally {
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const value = useMemo(
    () => ({
      profile,
      config,
      loaded,
      hasProfile: Boolean(profile?.full_name),
      refresh,
    }),
    [profile, config, loaded, refresh],
  )

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>
}

export function useAppState(): AppStateValue {
  const ctx = useContext(AppStateContext)
  if (!ctx) throw new Error('useAppState must be used within AppStateProvider')
  return ctx
}
