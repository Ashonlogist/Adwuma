// Scheduled ingestion from Target Companies' own career pages. These are the
// "small business not on aggregators" employers most likely to hire this
// candidate. Runs politely (rate-limited, identifying UA, robots-aware).

import { politeFetch, robotsAllowed, sleep, errMsg } from '../_shared/ai.ts'
import { getSupabaseAdmin } from '../_shared/supabase.ts'
import { scorePendingJobs } from '../_shared/ranking.ts'
import { isScheduledRequest } from '../_shared/guard.ts'
import { corsHeaders } from '../_shared/cors.ts'

const CAREER_PATHS = ['/careers', '/career', '/jobs', '/careers/jobs', '/career/jobs']

function looksLikeJob(link: string, text: string): boolean {
  const lower = `${link} ${text}`.toLowerCase()
  return /(job|career|position|vacancy|technician|repair|engineer|opening|join)/.test(lower)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (!isScheduledRequest(req)) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: corsHeaders })
  }
  try {
    const sb = getSupabaseAdmin()

    const { data: targets } = await sb.from('target_companies').select('*, company:companies(*)')
    if (!targets || targets.length === 0) {
      return new Response(JSON.stringify({ ingested: 0 }), { headers: corsHeaders })
    }

    let totalIngested = 0
    const checked = new Set<string>()

    for (const target of targets) {
      const company = target.company
      if (!company?.website) continue
      const owner = target.owner_id
      if (checked.has(`${owner}:${company.id}`)) continue
      checked.add(`${owner}:${company.id}`)

      let jobsPageUrl: string | null = null
      let pageHtml: string | null = null

      for (const path of CAREER_PATHS) {
        const url = new URL(path, company.website)
        if (!(await robotsAllowed(url))) continue
        const html = await politeFetch(url.toString())
        if (html) {
          jobsPageUrl = url.toString()
          pageHtml = html
          break
        }
        await sleep(400)
      }
      if (!pageHtml || !jobsPageUrl) {
        await sb.from('target_companies').update({ last_checked_at: new Date().toISOString() }).eq('id', target.id)
        continue
      }

      // Extract internal links that look like job postings.
      const linkRe = /<a[^>]+href="([^"]+)"/gi
      const base = new URL(jobsPageUrl)
      const candidates = new Map<string, string>()
      for (const m of pageHtml.matchAll(linkRe)) {
        const href = m[1]
        let url: URL
        try {
          url = new URL(href, base)
        } catch {
          continue
        }
        if (url.hostname !== base.hostname) continue
        if (looksLikeJob(url.pathname, '')) {
          candidates.set(url.pathname, url.toString())
        }
      }

      let added = 0
      for (const [path, link] of candidates) {
        if (added >= 15) break
        const now = new Date().toISOString()
        const title = path
          .split('/')
          .filter(Boolean)
          .pop()
          ?.replace(/[-_]/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase()) ?? 'Job opening'
        const { error } = await sb.from('jobs').upsert(
          {
            owner_id: owner,
            title: title.slice(0, 300),
            company_name: company.name.slice(0, 200),
            company_id: company.id,
            location: null,
            country: company.country ?? null,
            description: `Sourced from ${company.name}'s careers page (${jobsPageUrl}). Open the link for full details.`,
            salary_min: null,
            salary_max: null,
            salary_currency: null,
            source: 'company_careers',
            source_url: link,
            posted_date: now.slice(0, 10),
            raw_payload: {},
            relevance_status: 'pending',
            status: 'active',
            created_at: now,
            updated_at: now,
          },
          { onConflict: 'owner_id,source_url' },
        )
        if (!error) {
          added += 1
          totalIngested += 1
        }
        await sleep(250)
      }

      await sb.from('target_companies').update({ last_checked_at: new Date().toISOString() }).eq('id', target.id)
      await scorePendingJobs(owner)
    }

    return new Response(JSON.stringify({ ingested: totalIngested }), {
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: errMsg(err) }), { status: 500, headers: corsHeaders })
  }
})
