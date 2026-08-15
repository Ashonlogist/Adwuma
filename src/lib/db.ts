// Data access layer. Two backends:
//
//  - "supabase": real Postgres via the Supabase client (RLS scoped by
//    auth.uid()). Edge Functions handle the heavy AI/server work.
//  - "demo": localStorage-backed store so the product is fully usable
//    without any backend credentials.
//
// Every public function below works in both modes with identical signatures.

import { getSupabase } from './supabase'
import { mode } from './env'
import { DEMO_KEY } from './env'
import { DEFAULT_RELEVANCE_THRESHOLD, DEFAULT_SOURCES } from './constants'
import {
  demoAppConfig,
  demoApplications,
  demoCompanies,
  demoContacts,
  demoJobs,
  demoOwnerId,
  demoProfile,
  demoTargetCompanies,
  demoAds,
  type DemoSchema,
} from './mock-data'
import type {
  Ad,
  AdInput,
  AdPlacement,
  AppConfig,
  Application,
  ApplicationWithRelations,
  CandidateProfile,
  Channel,
  Company,
  Contact,
  ContactWithCompany,
  GmailAccount,
  Job,
  JobCandidate,
  JobWithCompany,
  MonetizationMode,
  PlatformEmailStatus,
  SiteConfig,
  Subscription,
  TargetCompany,
  TargetCompanyWithCompany,
} from './types'

// ---------------------------------------------------------------------------
// Demo store
// ---------------------------------------------------------------------------

function loadDemo(): DemoSchema {
  try {
    const raw = localStorage.getItem(DEMO_KEY)
    if (raw) return JSON.parse(raw) as DemoSchema
  } catch {
    // fall through to reseed
  }
  return {
    candidate_profile: [demoProfile],
    companies: demoCompanies,
    jobs: demoJobs,
    contacts: demoContacts,
    applications: demoApplications,
    target_companies: demoTargetCompanies,
    app_config: [demoAppConfig],
    ads: demoAds,
  }
}

function persistDemo(data: DemoSchema) {
  localStorage.setItem(DEMO_KEY, JSON.stringify(data))
}

let demoCache: DemoSchema | null = null
function getDemo(): DemoSchema {
  if (!demoCache) demoCache = loadDemo()
  return demoCache
}

const isDemo = () => mode() === 'demo'

const uid = () =>
  crypto.randomUUID?.() ??
  `${Date.now()}-${Math.random().toString(36).slice(2)}`

async function demoOwner(): Promise<string> {
  return demoOwnerId
}

async function supabaseOwner(): Promise<string> {
  const sb = getSupabase()
  if (!sb) throw new Error('Supabase is not configured')
  const { data } = await sb.auth.getUser()
  if (!data.user) throw new Error('Not signed in')
  return data.user.id
}

function ownerId(): Promise<string> {
  return isDemo() ? demoOwner() : supabaseOwner()
}

// ---------------------------------------------------------------------------
// Candidate profile
// ---------------------------------------------------------------------------

export async function getProfile(): Promise<CandidateProfile | null> {
  const owner = await ownerId()
  if (isDemo()) {
    return getDemo().candidate_profile.find((p) => p.owner_id === owner) ?? null
  }
  const sb = getSupabase()!
  const { data, error } = await sb
    .from('candidate_profile')
    .select('*')
    .eq('owner_id', owner)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return (data as CandidateProfile) ?? null
}

export async function saveProfile(
  profile: Omit<CandidateProfile, 'id' | 'owner_id' | 'created_at' | 'updated_at'> &
    Partial<Pick<CandidateProfile, 'id'>>,
): Promise<CandidateProfile> {
  const owner = await ownerId()
  const now = new Date().toISOString()
  // Only these columns belong to the user; id/owner_id/timestamps are server-managed.
  const persistable = {
    full_name: profile.full_name,
    email: profile.email,
    phone: profile.phone,
    whatsapp: profile.whatsapp,
    passport_country: profile.passport_country,
    passport_expiry: profile.passport_expiry,
    passport_number: profile.passport_number,
    primary_trade: profile.primary_trade,
    skills: profile.skills,
    brands: profile.brands,
    years_experience: profile.years_experience,
    certifications: profile.certifications,
    languages: profile.languages,
    target_countries: profile.target_countries,
    open_to_any_country: profile.open_to_any_country,
    relocation_timeline: profile.relocation_timeline,
    salary_floor: profile.salary_floor,
    willingness_notes: profile.willingness_notes,
    bio: profile.bio,
    portfolio: profile.portfolio,
  }
  if (isDemo()) {
    const data = getDemo()
    const existing = data.candidate_profile.find((p) => p.owner_id === owner)
    if (existing) {
      Object.assign(existing, persistable, { owner_id: owner, updated_at: now })
    } else {
      data.candidate_profile.push({
        id: uid(),
        owner_id: owner,
        ...persistable,
        created_at: now,
        updated_at: now,
      } as CandidateProfile)
    }
    persistDemo(data)
    return data.candidate_profile.find((p) => p.owner_id === owner)!
  }
  const sb = getSupabase()!
  const { data: existing } = await sb
    .from('candidate_profile')
    .select('id')
    .eq('owner_id', owner)
    .maybeSingle()
  if (existing) {
    const { data, error } = await sb
      .from('candidate_profile')
      .update({ ...persistable })
      .eq('owner_id', owner)
      .select('*')
      .single()
    if (error) throw new Error(error.message)
    return data as CandidateProfile
  }
  const { data, error } = await sb
    .from('candidate_profile')
    .insert({ owner_id: owner, ...persistable, created_at: now, updated_at: now })
    .select('*')
    .single()
  if (error) throw new Error(error.message)
  if (persistable.email) void sendWelcomeEmail(persistable.email, persistable.full_name ?? '')
  return data as CandidateProfile
}

// ---------------------------------------------------------------------------
// Companies
// ---------------------------------------------------------------------------

export async function listCompanies(): Promise<Company[]> {
  const owner = await ownerId()
  if (isDemo()) {
    return getDemo().companies.filter((c) => c.owner_id === owner)
  }
  const sb = getSupabase()!
  const { data, error } = await sb
    .from('companies')
    .select('*')
    .eq('owner_id', owner)
    .order('name')
  if (error) throw new Error(error.message)
  return (data as Company[]) ?? []
}

export async function getCompany(id: string): Promise<Company | null> {
  if (isDemo()) {
    return getDemo().companies.find((c) => c.id === id) ?? null
  }
  const sb = getSupabase()!
  const { data, error } = await sb.from('companies').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(error.message)
  return (data as Company) ?? null
}

/** Returns the company row, creating it if needed (keyed by name per owner). */
export async function ensureCompany(input: {
  name: string
  website?: string | null
  country?: string | null
  notes?: string | null
}): Promise<Company> {
  const owner = await ownerId()
  const name = input.name.trim()
  if (isDemo()) {
    const data = getDemo()
    const existing = data.companies.find(
      (c) => c.owner_id === owner && c.name.toLowerCase() === name.toLowerCase(),
    )
    if (existing) return existing
    const company: Company = {
      id: uid(),
      owner_id: owner,
      name,
      website: input.website ?? null,
      country: input.country ?? null,
      notes: input.notes ?? null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }
    data.companies.push(company)
    persistDemo(data)
    return company
  }
  const sb = getSupabase()!
  const { data: existing } = await sb
    .from('companies')
    .select('*')
    .eq('owner_id', owner)
    .ilike('name', name)
    .maybeSingle()
  if (existing) return existing as Company
  const { data, error } = await sb
    .from('companies')
    .insert({ owner_id: owner, name, website: input.website ?? null, country: input.country ?? null, notes: input.notes ?? null })
    .select('*')
    .single()
  if (error) throw new Error(error.message)
  return data as Company
}

export async function updateCompany(
  id: string,
  patch: Partial<Pick<Company, 'website' | 'country' | 'notes' | 'name'>>,
): Promise<void> {
  if (isDemo()) {
    const data = getDemo()
    const c = data.companies.find((x) => x.id === id)
    if (c) Object.assign(c, patch, { updated_at: new Date().toISOString() })
    persistDemo(data)
    return
  }
  const sb = getSupabase()!
  const { error } = await sb.from('companies').update(patch).eq('id', id)
  if (error) throw new Error(error.message)
}

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

export type JobFilter = {
  status?: 'active' | 'archived'
  minScore?: number
  country?: string | null
  search?: string | null
  includeUnscored?: boolean
}

export async function listJobs(filter: JobFilter = {}): Promise<JobWithCompany[]> {
  const owner = await ownerId()
  if (isDemo()) {
    let rows = getDemo().jobs.filter((j) => j.owner_id === owner)
    if (filter.status) rows = rows.filter((j) => j.status === filter.status)
    if (filter.country) rows = rows.filter((j) => j.country === filter.country)
    if (filter.search) {
      const q = filter.search.toLowerCase()
      rows = rows.filter(
        (j) =>
          j.title.toLowerCase().includes(q) ||
          j.company_name.toLowerCase().includes(q) ||
          (j.description ?? '').toLowerCase().includes(q),
      )
    }
    const companies = getDemo().companies
    return rows
      .map((job) => ({
        ...job,
        company: job.company_id ? companies.find((c) => c.id === job.company_id) ?? null : null,
      }))
      .sort((a, b) => (b.relevance_score ?? -1) - (a.relevance_score ?? -1))
  }
  const sb = getSupabase()!
  let query = sb
    .from('jobs')
    .select('*, company:companies(*, contacts(id, email, whatsapp_number))')
    .eq('owner_id', owner)
  if (filter.status) query = query.eq('status', filter.status)
  if (filter.country) query = query.eq('country', filter.country)
  if (filter.search) query = query.ilike('title', `%${filter.search}%`)
  const { data, error } = await query.order('relevance_score', { ascending: false, nullsFirst: false })
  if (error) throw new Error(error.message)
  return (data as JobWithCompany[]) ?? []
}

export async function getJob(id: string): Promise<JobWithCompany | null> {
  if (isDemo()) {
    const job = getDemo().jobs.find((j) => j.id === id) ?? null
    if (!job) return null
    const company = job.company_id
      ? getDemo().companies.find((c) => c.id === job.company_id) ?? null
      : null
    return { ...job, company }
  }
  const sb = getSupabase()!
  const { data, error } = await sb
    .from('jobs')
    .select('*, company:companies(*, contacts(id, email, whatsapp_number, name, role_title, confidence, source_url, notes, linkedin_url, facebook_url, instagram_url))')
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return (data as unknown as JobWithCompany) ?? null
}

// ---------------------------------------------------------------------------
// On-demand discovery & ingestion
// ---------------------------------------------------------------------------

async function invokeFn(name: string, body?: unknown): Promise<unknown> {
  const sb = getSupabase()
  if (!sb) throw new Error('Supabase is not configured')
  const { data, error } = await sb.functions.invoke(name, {
    body: (body ?? {}) as Record<string, unknown>,
  })
  if (error) {
    const ctx = error.context as { message?: string; error?: string } | string | undefined
    const msg =
      (typeof ctx === 'string' ? ctx : ctx?.message ?? ctx?.error) ?? error.message
    throw new Error(msg)
  }
  return data
}

/** "Find jobs" — search Adzuna live and return candidates for review. */
export async function searchJobs(
  q: string,
  countries: string[],
  limit = 20,
  all = false,
  orTerms: string[] = [],
): Promise<JobCandidate[]> {
  if (isDemo()) {
    const seeded = getDemo().jobs.filter((j) => j.source === 'adzuna')
    const candidates: JobCandidate[] = seeded.map((j) => ({
      title: j.title,
      company_name: j.company_name,
      location: j.location,
      country: j.country,
      description: j.description,
      salary_min: j.salary_min,
      salary_max: j.salary_max,
      salary_currency: j.salary_currency,
      source: j.source,
      source_url: j.source_url,
      posted_date: j.posted_date,
      raw_payload: j.raw_payload,
    }))
    return candidates.slice(0, limit)
  }
  const res = (await invokeFn('search-jobs', { q, countries, limit, all, orTerms })) as {
    jobs?: JobCandidate[]
  } | null
  return res?.jobs ?? []
}

/** Trigger an ingestion source now ("Fetch now"). Runs for the signed-in user. */
export async function triggerIngest(kind: 'adzuna' | 'rss' | 'api'): Promise<number> {
  if (isDemo()) return 0
  const res = (await invokeFn(`ingest-${kind}`, {})) as { ingested?: number } | null
  return res?.ingested ?? 0
}

/** Build a scoreable Job stub from a search candidate (temp id; insert later). */
export function candidateToJob(c: JobCandidate, index: number): Job {
  const now = new Date().toISOString()
  return {
    id: `cand-${index}`,
    owner_id: '',
    title: c.title,
    company_name: c.company_name,
    company_id: null,
    location: c.location,
    country: c.country,
    description: c.description,
    salary_min: c.salary_min,
    salary_max: c.salary_max,
    salary_currency: c.salary_currency,
    source: c.source,
    source_url: c.source_url,
    posted_date: c.posted_date,
    raw_payload: c.raw_payload,
    relevance_score: null,
    relevance_rationale: null,
    relevance_status: 'pending',
    status: 'active',
    created_at: now,
    updated_at: now,
  }
}

export type NewJob = {
  title: string
  company_name: string
  location?: string | null
  country?: string | null
  description?: string | null
  source: Job['source']
  source_url?: string | null
  posted_date?: string | null
  raw_payload?: Record<string, unknown>
}

/** Insert with dedupe. Returns { job, created } — created=false when a match exists. */
export async function insertJob(input: NewJob): Promise<{ job: Job; created: boolean }> {
  const owner = await ownerId()
  if (isDemo()) {
    const data = getDemo()
    const match = data.jobs.find(
      (j) =>
        j.owner_id === owner &&
        ((input.source_url && j.source_url === input.source_url) ||
          (j.title.trim().toLowerCase() === input.title.trim().toLowerCase() &&
            j.company_name.trim().toLowerCase() === input.company_name.trim().toLowerCase() &&
            (j.country ?? null) === (input.country ?? null))),
    )
    if (match) return { job: match, created: false }
    const now = new Date().toISOString()
    const job: Job = {
      id: uid(),
      owner_id: owner,
      title: input.title,
      company_name: input.company_name,
      company_id: null,
      location: input.location ?? null,
      country: input.country ?? null,
      description: input.description ?? null,
      salary_min: null,
      salary_max: null,
      salary_currency: null,
      source: input.source,
      source_url: input.source_url ?? null,
      posted_date: input.posted_date ?? null,
      raw_payload: input.raw_payload ?? {},
      relevance_score: null,
      relevance_rationale: null,
      relevance_status: 'pending',
      status: 'active',
      created_at: now,
      updated_at: now,
    }
    data.jobs.push(job)
    persistDemo(data)
    return { job, created: true }
  }
  const sb = getSupabase()!
  if (input.source_url) {
    const { data: existing } = await sb
      .from('jobs')
      .select('*')
      .eq('owner_id', owner)
      .eq('source_url', input.source_url)
      .maybeSingle()
    if (existing) return { job: existing as Job, created: false }
  }
  const { data, error } = await sb
    .from('jobs')
    .insert({ owner_id: owner, ...input, company_id: null, salary_min: null, salary_max: null, salary_currency: null, relevance_score: null, relevance_rationale: null, relevance_status: 'pending', status: 'active' })
    .select('*')
    .single()
  if (error) throw new Error(error.message)
  return { job: data as Job, created: true }
}

export async function updateJob(
  id: string,
  patch: Partial<Pick<Job, 'relevance_score' | 'relevance_rationale' | 'relevance_status' | 'visa_flag' | 'status' | 'company_id'>>,
): Promise<void> {
  if (isDemo()) {
    const data = getDemo()
    const j = data.jobs.find((x) => x.id === id)
    if (j) Object.assign(j, patch, { updated_at: new Date().toISOString() })
    persistDemo(data)
    return
  }
  const sb = getSupabase()!
  const { error } = await sb.from('jobs').update(patch).eq('id', id)
  if (error) throw new Error(error.message)
}

export async function archiveJob(id: string): Promise<void> {
  await updateJob(id, { status: 'archived' })
}

// ---------------------------------------------------------------------------
// Contacts
// ---------------------------------------------------------------------------

export type ContactInput = Omit<Contact, 'id' | 'owner_id' | 'created_at' | 'updated_at'>

export async function listContacts(companyId?: string): Promise<Contact[]> {
  const owner = await ownerId()
  if (isDemo()) {
    let rows = getDemo().contacts.filter((c) => c.owner_id === owner)
    if (companyId) rows = rows.filter((c) => c.company_id === companyId)
    return rows
  }
  const sb = getSupabase()!
  let query = sb.from('contacts').select('*').eq('owner_id', owner)
  if (companyId) query = query.eq('company_id', companyId)
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return (data as Contact[]) ?? []
}

export async function listContactsWithCompany(): Promise<ContactWithCompany[]> {
  const owner = await ownerId()
  if (isDemo()) {
    const companies = getDemo().companies
    return getDemo()
      .contacts.filter((c) => c.owner_id === owner)
      .map((contact) => ({
        ...contact,
        company: contact.company_id ? companies.find((c) => c.id === contact.company_id) ?? null : null,
      }))
  }
  const sb = getSupabase()!
  const { data, error } = await sb
    .from('contacts')
    .select('*, company:companies(*)')
    .eq('owner_id', owner)
  if (error) throw new Error(error.message)
  return (data as ContactWithCompany[]) ?? []
}

export async function upsertContact(input: ContactInput): Promise<Contact> {
  const owner = await ownerId()
  if (isDemo()) {
    const data = getDemo()
    const existing = data.contacts.find(
      (c) =>
        c.owner_id === owner &&
        c.company_id === input.company_id &&
        ((c.email && c.email === input.email) ||
          (c.whatsapp_number && c.whatsapp_number === input.whatsapp_number) ||
          (c.linkedin_url && c.linkedin_url === input.linkedin_url) ||
          (c.facebook_url && c.facebook_url === input.facebook_url) ||
          (c.instagram_url && c.instagram_url === input.instagram_url)),
    )
    const now = new Date().toISOString()
    if (existing) {
      Object.assign(existing, mergeContactInput(existing, input), { updated_at: now })
      persistDemo(data)
      return existing
    }
    const contact: Contact = { id: uid(), owner_id: owner, ...input, created_at: now, updated_at: now }
    data.contacts.push(contact)
    persistDemo(data)
    return contact
  }
  const sb = getSupabase()!
  const { data: rows } = await sb
    .from('contacts')
    .select('*')
    .eq('owner_id', owner)
    .eq('company_id', input.company_id ?? '')
  const match = (rows as Contact[] | null)?.find(
    (c) =>
      (c.email && input.email && c.email === input.email) ||
      (c.whatsapp_number && input.whatsapp_number && c.whatsapp_number === input.whatsapp_number) ||
      (c.linkedin_url && input.linkedin_url && c.linkedin_url === input.linkedin_url) ||
      (c.facebook_url && input.facebook_url && c.facebook_url === input.facebook_url) ||
      (c.instagram_url && input.instagram_url && c.instagram_url === input.instagram_url),
  )
  if (match) {
    const { data, error } = await sb
      .from('contacts')
      .update({ ...mergeContactInput(match, input), updated_at: new Date().toISOString() })
      .eq('id', match.id)
      .select('*')
      .single()
    if (error) throw new Error(error.message)
    return data as Contact
  }
  const { data, error } = await sb
    .from('contacts')
    .insert({ owner_id: owner, ...input })
    .select('*')
    .single()
  if (error) throw new Error(error.message)
  return data as Contact
}

export async function updateContact(id: string, patch: Partial<ContactInput>): Promise<void> {
  if (isDemo()) {
    const data = getDemo()
    const c = data.contacts.find((x) => x.id === id)
    if (c) Object.assign(c, mergeContactInput(c, patch), { updated_at: new Date().toISOString() })
    persistDemo(data)
    return
  }
  const sb = getSupabase()!
  const { error } = await sb
    .from('contacts')
    .update({ ...mergeContactInput({} as Contact, patch), updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) throw new Error(error.message)
}

// Merge a partial contact update over an existing row, keeping current values
// wherever the new input leaves a field null. Prevents discovery or edits from
// wiping a channel that was already found.
function mergeContactInput<T extends { email?: string | null; whatsapp_number?: string | null; linkedin_url?: string | null; facebook_url?: string | null; instagram_url?: string | null }>(
  existing: T,
  input: Partial<ContactInput>,
): Partial<Contact> {
  const patch: Partial<Contact> = {}
  for (const key of ['email', 'whatsapp_number', 'linkedin_url', 'facebook_url', 'instagram_url'] as const) {
    const v = input[key]
    if (v !== undefined && v !== null) patch[key] = v
    else if (existing[key]) patch[key] = existing[key] as string
  }
  for (const key of ['name', 'role_title', 'source_url', 'notes'] as const) {
    if (input[key] !== undefined) patch[key] = input[key] as string
  }
  if (input.confidence) patch.confidence = input.confidence
  return patch
}

export async function deleteContact(id: string): Promise<void> {
  if (isDemo()) {
    const data = getDemo()
    data.contacts = data.contacts.filter((c) => c.id !== id)
    persistDemo(data)
    return
  }
  const sb = getSupabase()!
  const { error } = await sb.from('contacts').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

// ---------------------------------------------------------------------------
// Applications
// ---------------------------------------------------------------------------

export type NewApplication = {
  job_id: string | null
  contact_id: string | null
  company_id: string | null
  channel: Channel
  draft_subject: string | null
  draft_body: string
}

export async function createApplication(input: NewApplication): Promise<Application> {
  const owner = await ownerId()
  const now = new Date().toISOString()
  if (isDemo()) {
    const data = getDemo()
    const app: Application = {
      id: uid(),
      owner_id: owner,
      ...input,
      status: 'drafted',
      sent_at: null,
      follow_up_sent_at: null,
      gmail_thread_id: null,
      gmail_message_id: null,
      last_reply_at: null,
      last_reply_snippet: null,
      last_updated_at: now,
      created_at: now,
    }
    data.applications.push(app)
    persistDemo(data)
    return app
  }
  const sb = getSupabase()!
  const { data, error } = await sb
    .from('applications')
    .insert({ owner_id: owner, ...input, status: 'drafted', sent_at: null, follow_up_sent_at: null, gmail_thread_id: null, gmail_message_id: null, last_reply_at: null, last_reply_snippet: null, last_updated_at: now })
    .select('*')
    .single()
  if (error) throw new Error(error.message)
  return data as Application
}

export async function updateApplication(
  id: string,
  patch: Partial<Pick<Application, 'draft_subject' | 'draft_body' | 'status' | 'sent_at' | 'follow_up_sent_at' | 'channel'>>,
): Promise<void> {
  if (isDemo()) {
    const data = getDemo()
    const a = data.applications.find((x) => x.id === id)
    if (a) Object.assign(a, patch, { last_updated_at: new Date().toISOString() })
    persistDemo(data)
    return
  }
  const sb = getSupabase()!
  const { error } = await sb
    .from('applications')
    .update({ ...patch, last_updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) throw new Error(error.message)
}

export async function deleteApplication(id: string): Promise<void> {
  if (isDemo()) {
    const data = getDemo()
    data.applications = data.applications.filter((a) => a.id !== id)
    persistDemo(data)
    return
  }
  const sb = getSupabase()!
  const { error } = await sb.from('applications').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

export async function listApplications(
  status?: Application['status'],
): Promise<ApplicationWithRelations[]> {
  const owner = await ownerId()
  if (isDemo()) {
    let rows = getDemo().applications.filter((a) => a.owner_id === owner)
    if (status) rows = rows.filter((a) => a.status === status)
    const { jobs, companies, contacts } = getDemo()
    return rows
      .map((app) => ({
        ...app,
        job: app.job_id ? jobs.find((j) => j.id === app.job_id) ?? null : null,
        company: app.company_id ? companies.find((c) => c.id === app.company_id) ?? null : null,
        contact: app.contact_id ? contacts.find((c) => c.id === app.contact_id) ?? null : null,
      }))
      .sort((a, b) => b.last_updated_at.localeCompare(a.last_updated_at))
  }
  const sb = getSupabase()!
  let query = sb
    .from('applications')
    .select('*, job:jobs(*), company:companies(*), contact:contacts(*)')
    .eq('owner_id', owner)
  if (status) query = query.eq('status', status)
  const { data, error } = await query.order('last_updated_at', { ascending: false })
  if (error) throw new Error(error.message)
  return (data as ApplicationWithRelations[]) ?? []
}

export async function getApplication(id: string): Promise<ApplicationWithRelations | null> {
  if (isDemo()) {
    const app = getDemo().applications.find((a) => a.id === id) ?? null
    if (!app) return null
    const { jobs, companies, contacts } = getDemo()
    return {
      ...app,
      job: app.job_id ? jobs.find((j) => j.id === app.job_id) ?? null : null,
      company: app.company_id ? companies.find((c) => c.id === app.company_id) ?? null : null,
      contact: app.contact_id ? contacts.find((c) => c.id === app.contact_id) ?? null : null,
    }
  }
  const sb = getSupabase()!
  const { data, error } = await sb
    .from('applications')
    .select('*, job:jobs(*), company:companies(*), contact:contacts(*)')
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return (data as unknown as ApplicationWithRelations) ?? null
}

// ---------------------------------------------------------------------------
// Target companies
// ---------------------------------------------------------------------------

export async function listTargetCompanies(): Promise<TargetCompanyWithCompany[]> {
  const owner = await ownerId()
  if (isDemo()) {
    const companies = getDemo().companies
    return getDemo()
      .target_companies.filter((t) => t.owner_id === owner)
      .map((t) => ({
        ...t,
        company: companies.find((c) => c.id === t.company_id) ?? null,
      }))
      .sort((a, b) => a.priority - b.priority)
  }
  const sb = getSupabase()!
  const { data, error } = await sb
    .from('target_companies')
    .select('*, company:companies(*)')
    .eq('owner_id', owner)
    .order('priority')
  if (error) throw new Error(error.message)
  return (data as TargetCompanyWithCompany[]) ?? []
}

export async function addTargetCompany(input: {
  company_id: string
  country?: string | null
  priority?: number
}): Promise<TargetCompany> {
  const owner = await ownerId()
  const now = new Date().toISOString()
  if (isDemo()) {
    const data = getDemo()
    const existing = data.target_companies.find(
      (t) => t.owner_id === owner && t.company_id === input.company_id,
    )
    if (existing) return existing
    const row: TargetCompany = {
      id: uid(),
      owner_id: owner,
      company_id: input.company_id,
      country: input.country ?? null,
      priority: input.priority ?? 3,
      last_checked_at: null,
      created_at: now,
    }
    data.target_companies.push(row)
    persistDemo(data)
    return row
  }
  const sb = getSupabase()!
  const { data, error } = await sb
    .from('target_companies')
    .insert({ owner_id: owner, company_id: input.company_id, country: input.country ?? null, priority: input.priority ?? 3 })
    .select('*')
    .single()
  if (error) throw new Error(error.message)
  return data as TargetCompany
}

export async function updateTargetCompany(
  id: string,
  patch: Partial<Pick<TargetCompany, 'priority' | 'country' | 'last_checked_at'>>,
): Promise<void> {
  if (isDemo()) {
    const data = getDemo()
    const t = data.target_companies.find((x) => x.id === id)
    if (t) Object.assign(t, patch)
    persistDemo(data)
    return
  }
  const sb = getSupabase()!
  const { error } = await sb.from('target_companies').update(patch).eq('id', id)
  if (error) throw new Error(error.message)
}

export async function removeTargetCompany(id: string): Promise<void> {
  if (isDemo()) {
    const data = getDemo()
    data.target_companies = data.target_companies.filter((t) => t.id !== id)
    persistDemo(data)
    return
  }
  const sb = getSupabase()!
  const { error } = await sb.from('target_companies').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

// ---------------------------------------------------------------------------
// App config
// ---------------------------------------------------------------------------

export async function getAppConfig(): Promise<AppConfig | null> {
  const owner = await ownerId()
  if (isDemo()) {
    return getDemo().app_config.find((c) => c.owner_id === owner) ?? null
  }
  const sb = getSupabase()!
  const { data, error } = await sb
    .from('app_config')
    .select('*')
    .eq('owner_id', owner)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (data) return data as AppConfig
  // No saved config yet — hand back sane defaults so settings/search work
  // immediately. Saving settings will persist a real row.
  return {
    id: '',
    owner_id: owner,
    relevance_threshold: DEFAULT_RELEVANCE_THRESHOLD,
    email_send_method: 'mailto',
    sources: DEFAULT_SOURCES,
    created_at: '',
    updated_at: '',
  }
}

export async function saveAppConfig(
  patch: Partial<Pick<AppConfig, 'relevance_threshold' | 'email_send_method' | 'sources'>>,
): Promise<AppConfig> {
  const owner = await ownerId()
  const now = new Date().toISOString()
  if (isDemo()) {
    const data = getDemo()
    const existing = data.app_config.find((c) => c.owner_id === owner)
    if (existing) {
      Object.assign(existing, patch, { updated_at: now })
    } else {
      data.app_config.push({
        id: uid(),
        owner_id: owner,
        relevance_threshold: 50,
        email_send_method: 'mailto',
        sources: [],
        ...patch,
        created_at: now,
        updated_at: now,
      })
    }
    persistDemo(data)
    return data.app_config.find((c) => c.owner_id === owner)!
  }
  const sb = getSupabase()!
  const { data: existing } = await sb.from('app_config').select('id').eq('owner_id', owner).maybeSingle()
  if (existing) {
    const { data, error } = await sb
      .from('app_config')
      .update({ ...patch, owner_id: owner })
      .eq('owner_id', owner)
      .select('*')
      .single()
    if (error) throw new Error(error.message)
    return data as AppConfig
  }
  const { data, error } = await sb
    .from('app_config')
    .insert({ owner_id: owner, ...patch })
    .select('*')
    .single()
  if (error) throw new Error(error.message)
  return data as AppConfig
}

// ---------------------------------------------------------------------------
// Ads (monetization, admin-managed, site-wide)
// ---------------------------------------------------------------------------

/** True in demo mode (the demo owner is the admin) and for admins in live. */
export async function isAdmin(): Promise<boolean> {
  if (isDemo()) return true
  const sb = getSupabase()!
  const { data: user } = await sb.auth.getUser()
  if (!user.user) return false
  const { data, error } = await sb.from('admins').select('user_id').eq('user_id', user.user.id).maybeSingle()
  if (error) throw new Error(error.message)
  return Boolean(data)
}

export async function listAds(placement?: AdPlacement): Promise<Ad[]> {
  const now = new Date().toISOString()
  if (isDemo()) {
    return getDemo().ads.filter(
      (a) =>
        a.enabled &&
        (!a.starts_at || a.starts_at <= now) &&
        (!a.ends_at || a.ends_at >= now) &&
        (!placement || a.placement === placement),
    )
  }
  const sb = getSupabase()!
  let q = sb.from('ads').select('*').eq('enabled', true)
  if (placement) q = q.eq('placement', placement)
  const { data, error } = await q
  if (error) throw new Error(error.message)
  return ((data ?? []) as Ad[]).filter(
    (a) => (!a.starts_at || a.starts_at <= now) && (!a.ends_at || a.ends_at >= now),
  )
}

export async function saveAd(input: AdInput, id?: string): Promise<Ad> {
  const now = new Date().toISOString()
  if (isDemo()) {
    const data = getDemo()
    if (id) {
      const existing = data.ads.find((a) => a.id === id)
      if (existing) Object.assign(existing, input, { updated_at: now })
      return data.ads.find((a) => a.id === id)!
    }
    const created: Ad = { id: uid(), ...input, created_at: now, updated_at: now }
    data.ads.push(created)
    persistDemo(data)
    return created
  }
  const sb = getSupabase()!
  if (id) {
    const { data, error } = await sb.from('ads').update(input).eq('id', id).select('*').single()
    if (error) throw new Error(error.message)
    return data as Ad
  }
  const { data, error } = await sb.from('ads').insert(input).select('*').single()
  if (error) throw new Error(error.message)
  return data as Ad
}

export async function deleteAd(id: string): Promise<void> {
  if (isDemo()) {
    const data = getDemo()
    data.ads = data.ads.filter((a) => a.id !== id)
    persistDemo(data)
    return
  }
  const sb = getSupabase()!
  const { error } = await sb.from('ads').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

// ---------------------------------------------------------------------------
// Monetization (site-wide mode + subscriptions)
// ---------------------------------------------------------------------------

const DEFAULT_MODE: MonetizationMode = 'donation'
const DEMO_SITE_MODE_KEY = 'adwuma_demo_site_mode'

function demoMode(): MonetizationMode {
  const v = localStorage.getItem(DEMO_SITE_MODE_KEY)
  return v === 'free' || v === 'donation' || v === 'freemium' || v === 'paywall' ? v : DEFAULT_MODE
}

export async function getSiteConfig(): Promise<SiteConfig> {
  if (isDemo()) {
    return { id: true, monetization_mode: demoMode(), updated_at: '' }
  }
  const sb = getSupabase()!
  const { data, error } = await sb.from('site_config').select('*').eq('id', true).maybeSingle()
  if (error) throw new Error(error.message)
  return (data as SiteConfig) ?? { id: true, monetization_mode: DEFAULT_MODE, updated_at: '' }
}

/** Admin only — flips the whole app's monetization model. RLS enforces this. */
export async function setMonetizationMode(mode: MonetizationMode): Promise<void> {
  if (isDemo()) {
    localStorage.setItem(DEMO_SITE_MODE_KEY, mode)
    return
  }
  const sb = getSupabase()!
  const { error } = await sb
    .from('site_config')
    .update({ monetization_mode: mode, updated_at: new Date().toISOString() })
    .eq('id', true)
  if (error) throw new Error(error.message)
}

export async function mySubscription(): Promise<Subscription | null> {
  if (isDemo()) return null
  const owner = await ownerId()
  const sb = getSupabase()!
  const { data, error } = await sb
    .from('subscriptions')
    .select('*')
    .eq('user_id', owner)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return (data as Subscription) ?? null
}

/**
 * Starts a Paystack checkout for the signed-in user (MoMo or card, GHS).
 * Redirects the browser to Paystack's hosted authorization page.
 */
export async function startSubscription(): Promise<void> {
  if (isDemo()) throw new Error('Subscriptions are not available in demo mode.')
  const res = (await invokeFn('paystack-subscribe', {})) as { authorization_url?: string | null; already_active?: boolean; error?: string }
  if (res.already_active) return
  if (!res.authorization_url) throw new Error(res.error ?? 'Could not start checkout')
  window.location.assign(res.authorization_url)
}

// ---------------------------------------------------------------------------
// Gmail connection & sending
// ---------------------------------------------------------------------------

/** Returns the signed-in user's Gmail connection (public fields only), or null. */
export async function listGmailAccount(): Promise<GmailAccount | null> {
  if (isDemo()) return null
  const sb = getSupabase()!
  const { data, error } = await sb
    .from('gmail_accounts_public')
    .select('id, owner_id, email, scopes, created_at, updated_at')
    .maybeSingle()
  if (error) throw new Error(error.message)
  return (data as GmailAccount | null) ?? null
}

/**
 * Kicks off the Google consent flow. Returns a URL the browser should
 * navigate to (the server-side state token binds it to this user).
 */
export async function connectGmail(): Promise<string> {
  if (isDemo()) throw new Error('Gmail connection is not available in demo mode.')
  const res = (await invokeFn('gmail-oauth', { action: 'start' })) as { url?: string; error?: string }
  if (!res.url) throw new Error(res.error ?? 'Could not start Gmail connection')
  return res.url
}

/** Revokes the user's Gmail access and deletes the stored connection. */
export async function disconnectGmail(): Promise<void> {
  if (isDemo()) return
  await invokeFn('gmail-oauth', { action: 'disconnect' })
}

/** Sends an approved email draft from the user's own Gmail account. */
export async function sendApplicationViaGmail(applicationId: string): Promise<{ threadId: string }> {
  if (isDemo()) throw new Error('Gmail sending is not available in demo mode.')
  const res = (await invokeFn('gmail-send', { application_id: applicationId })) as {
    threadId?: string
    error?: string
  }
  if (res.error || !res.threadId) throw new Error(res.error ?? 'Gmail send failed.')
  return { threadId: res.threadId }
}

/** Checks sent threads for replies and flips statuses to "replied". */
export async function syncGmailReplies(): Promise<{ updated: number }> {
  if (isDemo()) return { updated: 0 }
  const res = (await invokeFn('gmail-sync', {})) as { updated?: number; error?: string }
  if (res.error) throw new Error(res.error)
  return { updated: res.updated ?? 0 }
}

// ---------------------------------------------------------------------------
// Platform email (owner's domain — welcome, receipts, test)
// ---------------------------------------------------------------------------

/** Whether the platform email system (Resend + the owner's domain) is live. */
export async function getPlatformEmailStatus(): Promise<PlatformEmailStatus> {
  if (isDemo()) return { configured: false, reason: 'Available in live mode only.' }
  const res = (await invokeFn('send-email', { action: 'status' })) as PlatformEmailStatus & { error?: string }
  return { configured: res.configured, from: res.from, reason: res.reason ?? res.error }
}

/** Sends the welcome email for a newly-created profile. Never throws. */
export async function sendWelcomeEmail(email: string, name: string): Promise<void> {
  if (isDemo()) return
  try {
    await invokeFn('send-email', { to: email, template: 'welcome', data: { name } })
  } catch {
    // Platform email may not be configured yet — never block profile saving.
  }
}

/** Sends a test message to verify the platform email system end-to-end. */
export async function sendTestEmail(to: string): Promise<void> {
  if (isDemo()) throw new Error('Platform email is not available in demo mode.')
  const res = (await invokeFn('send-email', { to, template: 'test' })) as { ok?: boolean; error?: string }
  if (!res.ok) throw new Error(res.error ?? 'Could not send test email')
}

// ---------------------------------------------------------------------------
// Misc helpers
// ---------------------------------------------------------------------------

/** Demo store access for dev/testing (e.g. "reset demo data" button). */
export function resetDemoData() {
  demoCache = null
  localStorage.removeItem(DEMO_KEY)
  localStorage.removeItem(DEMO_SITE_MODE_KEY)
}

export const isDemoMode = isDemo
