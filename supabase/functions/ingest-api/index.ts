// Scheduled ingestion from free public job APIs beyond Adzuna:
//   Remotive  (remote jobs, mixed roles)  https://remotive.com/api/remote-jobs
//   RemoteOK  (remote tech/dev)           https://remoteok.com/api
//   Arbeitnow (Germany-focused)           https://www.arbeitnow.com/api/job-board-api
//   Jobicy    (remote, mixed)             https://jobicy.com/api/v2/remote-jobs
// These have no official key requirement and permissive ToS (link-back in the
// case of RemoteOK). Sources are toggled in settings under "API sources".
// Jobs are lightly filtered by profile keywords before insert, then scored by
// the shared relevance engine — so irrelevant noise stays out of the feed.

import { getSupabaseAdmin } from '../_shared/supabase.ts'
import { scorePendingJobsSafe } from '../_shared/ranking.ts'
import { isScheduledRequest } from '../_shared/guard.ts'
import { getUserFromRequest } from '../_shared/auth.ts'
import { corsHeaders } from '../_shared/cors.ts'
import { errMsg } from '../_shared/ai.ts'

const MAX_NEW_PER_RUN = 60

// Human-friendly labels + descriptions shown in settings.
export const API_SOURCES: Record<string, { label: string; note: string }> = {
  remotive: { label: 'Remotive', note: 'Remote jobs across many roles.' },
  remoteok: { label: 'RemoteOK', note: 'Remote tech and development roles.' },
  arbeitnow: { label: 'Arbeitnow', note: 'Germany-based jobs (incl. English-speaking).' },
  jobicy: { label: 'Jobicy', note: 'Remote jobs across marketing, design and more.' },
}

function stripHtml(s: string): string {
  return s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

type RawJob = {
  title: string
  company_name: string
  location?: string | null
  country?: string | null
  description?: string | null
  salary_min?: number | null
  salary_max?: number | null
  salary_currency?: string | null
  source_url: string
  posted_date?: string | null
}

async function fetchRemotive(): Promise<RawJob[]> {
  const res = await fetch('https://remotive.com/api/remote-jobs?limit=60')
  if (!res.ok) throw new Error(`Remotive HTTP ${res.status}`)
  const data = (await res.json()) as { jobs?: Array<Record<string, unknown>> }
  return (data.jobs ?? [])
    .map((j) => ({
      title: String(j.title ?? '').slice(0, 300),
      company_name: String(j.company_name ?? '').slice(0, 200),
      location: j.candidate_required_location ? String(j.candidate_required_location) : null,
      country: null,
      description: String(j.excerpt ?? j.salary ?? '').slice(0, 10000) || null,
      salary_min: null,
      salary_max: null,
      salary_currency: null,
      source_url: String(j.url ?? ''),
      posted_date: j.date_posted ? String(j.date_posted).slice(0, 10) : null,
    }))
    .filter((j) => j.title && j.company_name && j.source_url)
}

async function fetchRemoteOk(): Promise<RawJob[]> {
  const res = await fetch('https://remoteok.com/api', {
    headers: { 'user-agent': 'AdwumaJobAssistant/1.0 (personal job-search tool)' },
  })
  if (!res.ok) throw new Error(`RemoteOK HTTP ${res.status}`)
  const data = (await res.json()) as Array<Record<string, unknown>>
  return data
    .filter((j) => typeof j.id !== 'undefined' && typeof j.position === 'string')
    .map((j) => ({
      title: String(j.position ?? '').slice(0, 300),
      company_name: String(j.company ?? '').slice(0, 200),
      location: j.location ? String(j.location).trim().slice(0, 200) || null : null,
      country: null,
      description: stripHtml(String(j.description ?? '')).slice(0, 10000) || null,
      salary_min: typeof j.salary_min === 'number' ? j.salary_min : null,
      salary_max: typeof j.salary_max === 'number' ? j.salary_max : null,
      salary_currency: null,
      source_url: String(j.url ?? ''),
      posted_date: j.date ? String(j.date).slice(0, 10) : null,
    }))
    .filter((j) => j.title && j.company_name && j.source_url)
}

async function fetchArbeitnow(): Promise<RawJob[]> {
  const res = await fetch('https://www.arbeitnow.com/api/job-board-api')
  if (!res.ok) throw new Error(`Arbeitnow HTTP ${res.status}`)
  const data = (await res.json()) as { data?: Array<Record<string, unknown>> }
  return (data.data ?? [])
    .map((j) => ({
      title: String(j.title ?? '').slice(0, 300),
      company_name: String(j.company_name ?? '').slice(0, 200),
      location: j.location ? String(j.location) : null,
      country: 'DE',
      description: stripHtml(String(j.description ?? '')).slice(0, 10000) || null,
      salary_min: null,
      salary_max: null,
      salary_currency: null,
      source_url: String(j.url ?? ''),
      posted_date: typeof j.created_at === 'number' ? new Date(j.created_at * 1000).toISOString().slice(0, 10) : null,
    }))
    .filter((j) => j.title && j.company_name && j.source_url)
}

async function fetchJobicy(): Promise<RawJob[]> {
  const res = await fetch('https://jobicy.com/api/v2/remote-jobs?count=60')
  if (!res.ok) throw new Error(`Jobicy HTTP ${res.status}`)
  const data = (await res.json()) as { jobs?: Array<Record<string, unknown>> }
  return (data.jobs ?? [])
    .map((j) => ({
      title: String(j.jobTitle ?? '').slice(0, 300),
      company_name: String(j.companyName ?? '').slice(0, 200),
      location: j.jobGeo ? String(j.jobGeo) : null,
      country: null,
      description: stripHtml(String(j.jobDescription ?? '')).slice(0, 10000) || null,
      salary_min: null,
      salary_max: null,
      salary_currency: null,
      source_url: String(j.url ?? ''),
      posted_date: j.pubDate ? String(j.pubDate).slice(0, 10) : null,
    }))
    .filter((j) => j.title && j.company_name && j.source_url)
}

const FETCHERS: Record<string, () => Promise<RawJob[]>> = {
  remotive: fetchRemotive,
  remoteok: fetchRemoteOk,
  arbeitnow: fetchArbeitnow,
  jobicy: fetchJobicy,
}

const STOPWORDS = new Set([
  'experience', 'skills', 'skill', 'good', 'great', 'work', 'job', 'jobs', 'general',
  'other', 'misc', 'able', 'willing', 'basic', 'strong', 'team', 'with', 'and', 'the',
  'service', 'services', 'support', 'handling', 'operations', 'assistant',
])

/** Loosely matches a job to the profile: title or description contains any
 *  meaningful profile keyword (word-boundary). Scoring AI separates wheat from
 *  chaff afterwards — this just keeps the obviously irrelevant out. */
function matchesProfile(title: string, description: string, terms: string[]): boolean {
  const hay = `${title} ${(description ?? '').slice(0, 1500)}`.toLowerCase()
  for (const term of terms) {
    const t = term.trim().toLowerCase()
    if (!t || t.length < 4) continue
    const pieces = t.split(/[\s,/+&-]+/).filter((w) => w.length >= 4 && !STOPWORDS.has(w))
    const candidates = pieces.length ? pieces : [t]
    for (const w of candidates) {
      if (new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(hay)) return true
    }
  }
  return false
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  const user = await getUserFromRequest(req)
  if (!user && !isScheduledRequest(req)) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: corsHeaders })
  }
  try {
    const sb = getSupabaseAdmin()

    let configsQuery = sb.from('app_config').select('*')
    if (user) configsQuery = configsQuery.eq('owner_id', user.id)
    const { data: configs } = await configsQuery
    if (!configs) return new Response(JSON.stringify({ ingested: 0 }), { headers: corsHeaders })

    let totalIngested = 0

    for (const config of configs) {
      const sources = (config.sources ?? []) as Array<{ type: string; enabled?: boolean; config?: { apis?: string[] } }>
      const apiSource = sources.find((s) => s.type === 'api')
      let apis: string[]
      if (apiSource?.enabled) {
        apis = (apiSource.config?.apis ?? []).filter((a) => a in FETCHERS)
      } else {
        // No saved config — default every API source on so the feed fills.
        apis = Object.keys(FETCHERS)
      }
      if (apis.length === 0) continue

      const { data: profile } = await sb
        .from('candidate_profile')
        .select('primary_trade, skills')
        .eq('owner_id', config.owner_id)
        .maybeSingle()
      const terms = [
        ...(profile?.skills ?? []),
        ...(profile?.primary_trade ? [profile.primary_trade] : []),
      ].filter((s): s is string => typeof s === 'string')

      for (const api of apis) {
        if (totalIngested >= MAX_NEW_PER_RUN) break
        try {
          const jobs = await FETCHERS[api]()
          for (const j of jobs) {
            if (totalIngested >= MAX_NEW_PER_RUN) break
            if (terms.length > 0 && !matchesProfile(j.title, j.description ?? '', terms)) continue
            const now = new Date().toISOString()
            const { error } = await sb.from('jobs').upsert(
              {
                owner_id: config.owner_id,
                title: j.title,
                company_name: j.company_name,
                location: j.location ?? null,
                country: j.country ?? null,
                description: j.description?.slice(0, 10000) ?? null,
                salary_min: j.salary_min ?? null,
                salary_max: j.salary_max ?? null,
                salary_currency: j.salary_currency ?? null,
                source: 'api',
                source_url: j.source_url,
                posted_date: j.posted_date ?? null,
                raw_payload: { api },
                relevance_status: 'pending',
                status: 'active',
                created_at: now,
                updated_at: now,
              },
              { onConflict: 'owner_id,source_url' },
            )
            if (!error) totalIngested += 1
          }
        } catch (err) {
          console.error(`API ingest failed for ${api}`, errMsg(err))
        }
      }
      await scorePendingJobsSafe(config.owner_id)
    }

    return new Response(JSON.stringify({ ingested: totalIngested }), {
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: errMsg(err) }), { status: 500, headers: corsHeaders })
  }
})
