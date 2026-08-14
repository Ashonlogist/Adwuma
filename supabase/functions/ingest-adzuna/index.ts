// Scheduled ingestion from the Adzuna public API (official, free, ToS-sanctioned).
// Config (app_id/app_key/countries) lives in the app_config.sources row per
// owner; keys must be set in Edge Function env as ADZUNA_APP_ID / ADZUNA_APP_KEY.
//
// Newly inserted jobs are scored immediately against the owner's profile.

import { getSupabaseAdmin } from '../_shared/supabase.ts'
import { scorePendingJobs } from '../_shared/ranking.ts'
import { isScheduledRequest } from '../_shared/guard.ts'
import { getUserFromRequest } from '../_shared/auth.ts'
import { corsHeaders } from '../_shared/cors.ts'
import { errMsg } from '../_shared/ai.ts'

const ADZUNA_API = 'https://api.adzuna.com/v1/api/jobs'

async function fetchAdzunaPage(appId: string, appKey: string, country: string, page = 1) {
  const url = `${ADZUNA_API}/${country}/search/${page}?app_id=${appId}&app_key=${appKey}&results_per_page=50&content-type=application/json&sort_by=date`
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

    let query = sb.from('app_config').select('*')
    if (user) query = query.eq('owner_id', user.id)
    const { data: configs } = await query
    if (!configs) return new Response(JSON.stringify({ ingested: 0 }), { headers: corsHeaders })

    const appId = Deno.env.get('ADZUNA_APP_ID')
    const appKey = Deno.env.get('ADZUNA_APP_KEY')
    if (!appId || !appKey) {
      return new Response(JSON.stringify({ error: 'ADZUNA_APP_ID / ADZUNA_APP_KEY not set' }), {
        status: 500,
        headers: corsHeaders,
      })
    }

    let totalIngested = 0

    for (const config of configs) {
      const source = (config.sources ?? []).find((s: { type: string; enabled?: boolean }) => s.type === 'adzuna')
      if (!source?.enabled) continue
      const countries = (source.config?.countries as string[] | undefined) ?? []
      for (const country of countries) {
        try {
          const data = await fetchAdzunaPage(appId, appKey, country)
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
                owner_id: config.owner_id,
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
      await scorePendingJobs(config.owner_id)
    }

    return new Response(JSON.stringify({ ingested: totalIngested }), {
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: errMsg(err) }), { status: 500, headers: corsHeaders })
  }
})
