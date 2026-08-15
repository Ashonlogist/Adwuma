// Adwuma domain types — mirror the Postgres schema in supabase/migrations/0001_schema.sql

export type Certification = {
  name: string
  issuer: string
  expiry?: string | null
}

export type PortfolioItem = {
  title: string
  description: string
  image_url?: string | null
}

export type CandidateProfile = {
  id: string
  owner_id: string
  full_name: string | null
  email: string | null
  phone: string | null
  whatsapp: string | null
  passport_country: string | null
  passport_expiry: string | null // ISO date
  passport_number: string | null
  primary_trade: string | null
  skills: string[]
  brands: string[]
  years_experience: number | null
  certifications: Certification[]
  languages: string[]
  target_countries: string[]
  open_to_any_country: boolean
  relocation_timeline: string | null
  salary_floor: number | null
  willingness_notes: string | null
  bio: string | null
  portfolio: PortfolioItem[]
  created_at: string
  updated_at: string
}

export type Company = {
  id: string
  owner_id: string
  name: string
  website: string | null
  country: string | null
  notes: string | null
  contacts_discovered_at?: string | null
  contacts?: Contact[]
  created_at: string
  updated_at: string
}

export type JobSource =
  | 'adzuna'
  | 'rss'
  | 'api'
  | 'company_careers'
  | 'manual'
  | 'linkedin_paste'

export type VisaStatus = 'yes' | 'no' | 'unknown'

export type Job = {
  id: string
  owner_id: string
  title: string
  company_name: string
  company_id: string | null
  location: string | null
  country: string | null
  description: string | null
  salary_min: number | null
  salary_max: number | null
  salary_currency: string | null
  source: JobSource
  source_url: string | null
  posted_date: string | null
  raw_payload: Record<string, unknown>
  relevance_score: number | null
  relevance_rationale: string | null
  relevance_status: 'pending' | 'scored' | 'failed'
  visa_flag?: VisaStatus | null
  status: 'active' | 'archived'
  created_at: string
  updated_at: string
}

export type ContactConfidence = 'verified' | 'found' | 'inferred'

export type Channel = 'email' | 'whatsapp' | 'linkedin' | 'facebook' | 'instagram' | 'sms' | 'phone'

export type Contact = {
  id: string
  owner_id: string
  company_id: string | null
  email: string | null
  whatsapp_number: string | null
  linkedin_url?: string | null
  facebook_url?: string | null
  instagram_url?: string | null
  name: string | null
  role_title: string | null
  confidence: ContactConfidence
  source_url: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

export type ApplicationStatus =
  | 'drafted'
  | 'sent'
  | 'replied'
  | 'interview'
  | 'offer'
  | 'rejected'
  | 'no_response'

export type Application = {
  id: string
  owner_id: string
  job_id: string | null
  contact_id: string | null
  company_id: string | null
  channel: Channel
  draft_subject: string | null
  draft_body: string
  status: ApplicationStatus
  sent_at: string | null
  follow_up_sent_at: string | null
  gmail_thread_id: string | null
  gmail_message_id: string | null
  last_reply_at: string | null
  last_reply_snippet: string | null
  last_updated_at: string
  created_at: string
}

/** Non-secret view of a user's Gmail connection (tokens never leave the server). */
export type GmailAccount = {
  id: string
  owner_id: string
  email: string
  scopes: string
  created_at: string
  updated_at: string
}

/** Live state of the platform email system (owner's domain via Resend). */
export type PlatformEmailStatus = {
  configured: boolean
  from?: string
  reason?: string
}

export type TargetCompany = {
  id: string
  owner_id: string
  company_id: string
  country: string | null
  priority: number
  last_checked_at: string | null
  created_at: string
}

export type SourceConfig = {
  type: 'adzuna' | 'rss' | 'api' | 'company_careers'
  label: string
  enabled: boolean
  /** adzuna: { app_id, app_key } in env/edge function, config here is region list etc. */
  config: Record<string, unknown>
}

export type RssFeedConfig = {
  label?: string
  url: string
}

/** A job found by on-demand search, before it's inserted into the feed. */
export type JobCandidate = {
  title: string
  company_name: string
  location: string | null
  country: string | null
  description: string | null
  salary_min: number | null
  salary_max: number | null
  salary_currency: string | null
  source: JobSource
  source_url: string | null
  posted_date: string | null
  raw_payload: Record<string, unknown>
}

export type AppConfig = {
  id: string
  owner_id: string
  relevance_threshold: number
  email_send_method: 'mailto' | 'api'
  sources: SourceConfig[]
  created_at: string
  updated_at: string
}

export type AdKind = 'sponsored' | 'adsense' | 'affiliate'
export type AdPlacement = 'feed' | 'sidebar'

export type Ad = {
  id: string
  kind: AdKind
  placement: AdPlacement
  title: string
  body: string | null
  cta_label: string
  cta_url: string
  enabled: boolean
  starts_at: string | null
  ends_at: string | null
  image_url: string | null
  video_url: string | null
  created_at: string
  updated_at: string
}

export type AdInput = {
  kind: AdKind
  placement: AdPlacement
  title: string
  body: string | null
  cta_label: string
  cta_url: string
  enabled: boolean
  starts_at: string | null
  ends_at: string | null
  image_url: string | null
  video_url: string | null
}

export type MonetizationMode = 'free' | 'donation' | 'freemium' | 'paywall'

export type SiteConfig = {
  id: boolean
  monetization_mode: MonetizationMode
  updated_at: string
}

export type Subscription = {
  id: string
  user_id: string
  provider_email: string | null
  status: 'active' | 'canceled' | 'expired'
  provider: string
  plan: string
  provider_customer_code: string | null
  provider_subscription_code: string | null
  started_at: string | null
  renews_at: string | null
  created_at: string
}

// ---------------- API / AI payloads ----------------

export type RankedJobResult = {
  job_id: string
  score: number
  rationale: string
  visa?: VisaStatus
}

export type DraftedMessage = {
  channel: Channel
  subject: string | null
  body: string
}

export type DiscoveredContactInput = {
  email?: string | null
  whatsapp_number?: string | null
  linkedin_url?: string | null
  facebook_url?: string | null
  instagram_url?: string | null
  name?: string | null
  role_title?: string | null
  confidence: ContactConfidence
  source_url?: string | null
  notes?: string | null
}

export type ResolvedCompanyInput = {
  name: string
  website?: string | null
  country?: string | null
  notes?: string | null
}

// ---------------- Relational view used by the UI ----------------

export type JobWithCompany = Job & {
  company: Company | null
}

export type ContactWithCompany = Contact & {
  company: Company | null
}

export type ApplicationWithRelations = Application & {
  job: Job | null
  contact: Contact | null
  company: Company | null
}

export type TargetCompanyWithCompany = TargetCompany & {
  company: Company | null
}

export type DraftedApplication = {
  job: JobWithCompany | null
  contact: ContactWithCompany | null
  applications: ApplicationWithRelations[]
}
