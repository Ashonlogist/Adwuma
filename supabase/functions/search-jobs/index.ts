// On-demand Adzuna job search, triggered by a signed-in user from the Job Feed
// ("Find jobs"). Returns normalized candidates for review — nothing is written.
// Scoring happens client-side against the user's profile before they add jobs.

import { corsHeaders } from '../_shared/cors.ts'
import { errMsg } from '../_shared/ai.ts'
import { getUserFromRequest } from '../_shared/auth.ts'

const ADZUNA_API = 'https://api.adzuna.com/v1/api/jobs'

// Adzuna's currently supported country codes (verified against their API).
const ALL_COUNTRIES = [
  'at', 'au', 'be', 'br', 'ca', 'ch', 'de', 'es', 'fr', 'gb',
  'in', 'it', 'mx', 'nl', 'nz', 'pl', 'sg', 'us', 'za',
]

type Candidate = {
  title: string
  company_name: string
  location: string | null
  country: string | null
  description: string | null
  salary_min: number | null
  salary_max: number | null
  salary_currency: string | null
  source: 'adzuna'
  source_url: string | null
  posted_date: string | null
  raw_payload: Record<string, unknown>
}

function normalize(r: Record<string, unknown>, country: string): Candidate | null {
  const title = typeof r.title === 'string' ? r.title : ''
  const company = (r.company as { display_name?: string } | undefined)?.display_name ?? ''
  const redirect = typeof r.redirect_url === 'string' ? r.redirect_url : ''
  if (!title || !company || !redirect) return null
  const loc = r.location as { display_name?: string } | undefined
  const salaryMin = typeof r.salary_min === 'number' ? r.salary_min : null
  const salaryMax = typeof r.salary_max === 'number' ? r.salary_max : null
  const created = typeof r.created === 'string' ? r.created : ''
  return {
    title: title.slice(0, 300),
    company_name: company.slice(0, 200),
    location: loc?.display_name ?? null,
    country: country.toUpperCase(),
    description: typeof r.description === 'string' ? r.description.slice(0, 10000) : null,
    salary_min: salaryMin,
    salary_max: salaryMax,
    salary_currency: 'local',
    source: 'adzuna',
    source_url: redirect,
    posted_date: created ? created.slice(0, 10) : null,
    raw_payload: { adzuna_id: typeof r.id === 'string' ? r.id : null, salary_is_predicted: r.salary_is_predicted ?? null },
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const user = await getUserFromRequest(req)
  if (!user) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: corsHeaders })
  }

  const appId = Deno.env.get('ADZUNA_APP_ID')
  const appKey = Deno.env.get('ADZUNA_APP_KEY')
  if (!appId || !appKey) {
    return new Response(
      JSON.stringify({ error: 'Adzuna is not configured yet — add ADZUNA_APP_ID / ADZUNA_APP_KEY.' }),
      { status: 503, headers: corsHeaders },
    )
  }

  let body: { q?: string; orTerms?: string[]; countries?: string[]; all?: boolean; limit?: number }
  try {
    body = await req.json()
  } catch {
    return new Response(JSON.stringify({ error: 'invalid JSON body' }), { status: 400, headers: corsHeaders })
  }

  const q = (body.q ?? '').trim()
  const wantAll = body.all === true
  const countries = wantAll
    ? ALL_COUNTRIES
    : Array.isArray(body.countries)
      ? body.countries.filter((c) => /^[a-z]{2}$/i.test(c)).map((c) => c.toLowerCase())
      : []
  const limit = Math.min(Math.max(Number(body.limit) || 20, 1), 50)
  // Profile-derived terms use OR semantics ("what_or"); a hand-typed query uses
  // AND ("what"). Both are optional but at least one must be present.
  const orTerms = Array.isArray(body.orTerms)
    ? body.orTerms
        .map((t) => String(t).trim().toLowerCase().slice(0, 32))
        .filter(Boolean)
        .slice(0, 6)
    : []
  if (!q && orTerms.length === 0) {
    return new Response(JSON.stringify({ error: 'query is required' }), { status: 400, headers: corsHeaders })
  }
  if (countries.length === 0) {
    return new Response(JSON.stringify({ error: 'at least one country code is required' }), { status: 400, headers: corsHeaders })
  }

  const chunks = await Promise.all(
    countries.map(async (country): Promise<Candidate[]> => {
      try {
        let url = `${ADZUNA_API}/${country}/search/1?app_id=${encodeURIComponent(appId)}&app_key=${encodeURIComponent(appKey)}&results_per_page=20&content-type=application/json&sort_by=relevance`
        if (q) url += `&what=${encodeURIComponent(q)}`
        if (orTerms.length) url += `&what_or=${encodeURIComponent(orTerms.join(','))}`
        const res = await fetch(url)
        if (!res.ok) {
          console.error(`Adzuna ${country} search HTTP ${res.status}`)
          return []
        }
        const data = (await res.json()) as { results?: unknown[] }
        const out: Candidate[] = []
        for (const raw of data.results ?? []) {
          const cand = normalize(raw as Record<string, unknown>, country)
          if (cand) out.push(cand)
        }
        return out
      } catch (err) {
        console.error(`Adzuna ${country} search failed`, errMsg(err))
        return []
      }
    }),
  )

  const jobs = chunks.flat()
  const seen = new Set<string>()
  const unique = jobs.filter((j) => {
    if (seen.has(j.source_url ?? '')) return false
    if (j.source_url) seen.add(j.source_url)
    return true
  })

  return new Response(
    JSON.stringify({ jobs: unique.slice(0, limit) }),
    { headers: { ...corsHeaders, 'content-type': 'application/json' } },
  )
})
