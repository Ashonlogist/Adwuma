// Scheduled ingestion from the Adzuna public API (official, free, ToS-sanctioned).
// Searches with terms derived from each owner's candidate profile, so the feed
// fills with roles that actually match the user. Sources can be configured in
// app_config.sources (per owner); users without a saved config get sensible
// defaults. Adzuna keys live in Edge Function env as ADZUNA_APP_ID/ADZUNA_APP_KEY.
//
// Newly inserted jobs are scored immediately against the owner's profile.

import { getSupabaseAdmin } from '../_shared/supabase.ts'
import { scorePendingJobsSafe } from '../_shared/ranking.ts'
import { isScheduledRequest } from '../_shared/guard.ts'
import { getUserFromRequest } from '../_shared/auth.ts'
import { corsHeaders } from '../_shared/cors.ts'
import { errMsg } from '../_shared/ai.ts'

const ADZUNA_API = 'https://api.adzuna.com/v1/api/jobs'

// Adzuna's currently supported country codes (verified against their API).
const ALL_COUNTRIES = [
  'at', 'au', 'be', 'br', 'ca', 'ch', 'de', 'es', 'fr', 'gb',
  'in', 'it', 'mx', 'nl', 'nz', 'pl', 'sg', 'us', 'za',
]

// Used when a user has a profile but hasn't saved an app_config yet — matches
// the defaults the client hands back in settings.
const DEFAULT_COUNTRIES = ['gb', 'de', 'pl', 'nl', 'es', 'ca', 'nz', 'sg', 'za']

// Keep the feed curated, not flooded: cap fresh inserts per scheduled run.
const MAX_NEW_PER_RUN = 60

type Profile = {
  owner_id: string
  primary_trade?: string | null
  skills?: string[] | null
}

/** Ranks profile terms so profession-like phrases win over generic ones. */
function termPriority(t: string): number {
  let p = 0
  if (/engineer|driver|nurse|accountant|welder|electrician|plumber|cook|chef|teacher|sales|manager|technician|assistant|operator/.test(t)) p += 2
  if (/experience|skills|good|great|work|job|general|other|misc/.test(t)) p -= 3
  if (t.length > 10) p -= 1
  return p
}

/**
 * Builds an Adzuna "what_or" (OR) query from the profile. Adzuna treats a plain
 * multi-word "what" as AND across every word, so a long profile string matches
 * nothing — the feed needs short role terms joined with commas instead.
 */
function buildOrQuery(profile?: Profile | null): string {
  const pool = [profile?.primary_trade, ...(profile?.skills ?? [])]
    .filter((s): s is string => typeof s === 'string' && s.trim().length >= 3)
    .map((s) => s.trim().toLowerCase().slice(0, 32))
  const terms = [...new Set(pool)]
    .sort((a, b) => termPriority(b) - termPriority(a))
    .slice(0, 4)
  // Always ask for visa-sponsored roles: for Ghana-based seekers they are the
  // difference between a viable move and a costly dead end.
  const visa = 'visa sponsorship'
  const final = terms.slice(0, 3)
  final.push(visa)
  return final.join(',')
}

async function fetchAdzunaPage(appId: string, appKey: string, country: string, orQuery: string, page = 1) {
  let url = `${ADZUNA_API}/${country}/search/${page}?app_id=${appId}&app_key=${appKey}&results_per_page=50&content-type=application/json&sort_by=date`
  if (orQuery) url += `&what_or=${encodeURIComponent(orQuery)}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Adzuna ${country} HTTP ${res.status}`)
  return res.json()
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  // Scheduled cron OR an authenticated user clicking "Fetch now" in settings.
  const user = await getUserFromRequest(req)
  if (!user && !isScheduledRequest(req)) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: corsHeaders })
  }
  try {
    const sb = getSupabaseAdmin()

    let profilesQuery = sb.from('candidate_profile').select('owner_id, primary_trade, skills')
    let configsQuery = sb.from('app_config').select('*')
    if (user) {
      profilesQuery = profilesQuery.eq('owner_id', user.id)
      configsQuery = configsQuery.eq('owner_id', user.id)
    }
    const [{ data: profiles }, { data: configs }] = await Promise.all([profilesQuery, configsQuery])
    const profileList = (profiles ?? []) as Profile[]
    const configList = (configs ?? []) as Array<{
      owner_id: string
      sources?: Array<{ type: string; enabled?: boolean; config?: { countries?: string[] } }>
    }>

    const configByOwner = new Map(configList.map((c) => [c.owner_id, c]))
    const profileByOwner = new Map(profileList.map((p) => [p.owner_id, p]))
    const owners = new Set([...configByOwner.keys(), ...profileByOwner.keys()])

    const appId = Deno.env.get('ADZUNA_APP_ID')
    const appKey = Deno.env.get('ADZUNA_APP_KEY')
    if (!appId || !appKey) {
      return new Response(JSON.stringify({ error: 'ADZUNA_APP_ID / ADZUNA_APP_KEY not set' }), {
        status: 500,
        headers: corsHeaders,
      })
    }

    let totalIngested = 0

    for (const ownerId of owners) {
      const config = configByOwner.get(ownerId)
      const profile = profileByOwner.get(ownerId)

      let countries: string[] | null = null
      if (config) {
        const source = (config.sources ?? []).find((s) => s.type === 'adzuna')
        if (!source?.enabled) continue
        countries = (source.config?.countries as string[] | undefined) ?? []
        if (countries.length === 0) continue
      } else {
        // No saved config — default Adzuna on so the feed fills automatically.
        countries = [...DEFAULT_COUNTRIES]
      }

      const orQuery = buildOrQuery(profile)
      for (const country of countries) {
        if (totalIngested >= MAX_NEW_PER_RUN) break
        if (!ALL_COUNTRIES.includes(country)) continue
        try {
          const data = await fetchAdzunaPage(appId, appKey, country, orQuery)
          const results: unknown[] = data?.results ?? []
          for (const raw of results) {
            const r = raw as {
              title?: string
              company?: { display_name?: string }
              location?: { display_name?: string }
              description?: string
              redirect_url?: string
              created?: string
              salary_min?: number
              salary_max?: number
              salary_is_predicted?: string
              id?: string
            }
            if (!r.title || !r.company?.display_name || !r.redirect_url) continue
            const now = new Date().toISOString()
            const { error } = await sb.from('jobs').upsert(
              {
                owner_id: ownerId,
                title: r.title.slice(0, 300),
                company_name: r.company.display_name.slice(0, 200),
                location: r.location?.display_name ?? null,
                country: country.toUpperCase(),
                description: r.description?.slice(0, 10000) ?? null,
                salary_min: r.salary_min ?? null,
                salary_max: r.salary_max ?? null,
                salary_currency: 'local',
                source: 'adzuna',
                source_url: r.redirect_url,
                posted_date: r.created?.slice(0, 10) ?? null,
                raw_payload: { adzuna_id: r.id, salary_is_predicted: r.salary_is_predicted },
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
          console.error(`Adzuna ingest failed for ${country}`, errMsg(err))
        }
      }
      await scorePendingJobsSafe(ownerId)
    }

    return new Response(JSON.stringify({ ingested: totalIngested }), {
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: errMsg(err) }), { status: 500, headers: corsHeaders })
  }
})
