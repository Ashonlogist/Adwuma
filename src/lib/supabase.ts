import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { env } from './env'
import type {
  Ad,
  AppConfig,
  Application,
  CandidateProfile,
  Company,
  Contact,
  Job,
  SiteConfig,
  Subscription,
  TargetCompany,
} from './types'

// Hand-written table shapes so queries stay typed without running the codegen
// tool against a live project. Row types mirror the domain types in types.ts.
type Table<T> = {
  Row: T
  Insert: Partial<T> & Record<string, unknown>
  Update: Partial<T> & Record<string, unknown>
  Relationships: []
}

export type Database = {
  public: {
    Tables: {
      candidate_profile: Table<CandidateProfile>
      companies: Table<Company>
      jobs: Table<Job>
      contacts: Table<Contact>
      applications: Table<Application>
      target_companies: Table<TargetCompany>
      app_config: Table<AppConfig>
      ads: Table<Ad>
      admins: Table<{ user_id: string; created_at: string }>
      site_config: Table<SiteConfig>
      subscriptions: Table<Subscription>
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

let client: SupabaseClient<Database> | null = null

export function getSupabase(): SupabaseClient<Database> | null {
  if (!env.supabaseUrl || !env.supabaseAnonKey) return null
  if (!client) {
    client = createClient<Database>(env.supabaseUrl, env.supabaseAnonKey)
  }
  return client
}
