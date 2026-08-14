// Environment configuration. In real mode the app talks to a Supabase
// project (auth + Postgres + Edge Functions). Without credentials it runs
// in a fully local "demo mode" backed by localStorage so the product is
// usable and testable before the backend is provisioned.
//
// Vite injects `import.meta.env`; outside Vite (Node smoke tests) we fall
// back to process.env.

const metaEnv: Record<string, string | undefined> =
  typeof import.meta !== 'undefined' && import.meta.env
    ? (import.meta.env as Record<string, string | undefined>)
    : {}

const g = globalThis as Record<string, unknown>
const proc = g.process as { env?: Record<string, string | undefined> } | undefined
const nodeEnv: Record<string, string | undefined> = proc?.env ?? {}

const read = (key: string): string | undefined => metaEnv[key] ?? nodeEnv[key]

const bool = (v: string | undefined) => v === 'true'

export const env = {
  supabaseUrl: read('VITE_SUPABASE_URL'),
  supabaseAnonKey: read('VITE_SUPABASE_ANON_KEY'),
  // Demo mode can be forced even when Supabase env vars exist.
  forceDemo: bool(read('VITE_FORCE_DEMO')),
}

export const isSupabaseConfigured = (): boolean =>
  !env.forceDemo && Boolean(env.supabaseUrl && env.supabaseAnonKey)

export const mode = (): 'supabase' | 'demo' =>
  isSupabaseConfigured() ? 'supabase' : 'demo'

// Demo mode uses its own local storage namespace.
export const DEMO_KEY = 'adwuma:demo:'
