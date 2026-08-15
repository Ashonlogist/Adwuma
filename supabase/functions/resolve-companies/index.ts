import { getSupabaseAdmin } from '../_shared/supabase.ts'
import { resolveCompanyWebsite } from '../_shared/company-resolve.ts'
import { isScheduledRequest } from '../_shared/guard.ts'
import { getUserFromRequest } from '../_shared/auth.ts'
import { corsHeaders } from '../_shared/cors.ts'
import { errMsg, sleep } from '../_shared/ai.ts'

// Backfills company records (with resolved websites) for feed jobs, so the
// feed only surfaces jobs whose company has a reachable website. Free-tier
// only: no AI calls, so a large backfill never burns shared Gemini quota.
// Jobs that cannot be resolved stay unlinked and are hidden from the feed,
// but get retried automatically on the next run.

const MAX_PER_RUN = 40
const PAGE_SIZE = 2000
// Free lookups (Wikidata + domain probes) are slow; cap a run by wall-clock so
// it always finishes inside the Edge Function's 150s idle budget. Name-only
// links to companies that already have a website cost nothing, so they always
// run first and are never counted against the time budget.
const TIME_BUDGET_MS = 60_000

type CompanyRow = { id: string; name: string; website: string | null; country: string | null }

async function resolveOwner(sb: ReturnType<typeof getSupabaseAdmin>, ownerId: string) {
  const [jobNamesRes, companiesRes] = await Promise.all([
    sb
      .from('jobs')
      .select('company_name, country')
      .eq('owner_id', ownerId)
      .is('company_id', null)
      .limit(PAGE_SIZE),
    sb
      .from('companies')
      .select('id, name, website, country')
      .eq('owner_id', ownerId)
      .limit(PAGE_SIZE),
  ])
  const jobNames = (jobNamesRes.data ?? []) as Array<{ company_name: string; country: string | null }>
  const companies = (companiesRes.data ?? []) as CompanyRow[]

  const byName = new Map(companies.map((c) => [c.name.toLowerCase(), c]))
  const candidates = new Map<string, string | null>() // lower name → country

  for (const job of jobNames) {
    const key = job.company_name.trim().toLowerCase()
    if (!key) continue
    if (!candidates.has(key)) candidates.set(key, job.country)
  }
  // Re-resolve companies we already created without a website.
  for (const c of companies) {
    if (c.website) continue
    const key = c.name.toLowerCase()
    if (!candidates.has(key)) candidates.set(key, c.country)
  }

  const resolved: string[] = []
  const linked: string[] = []
  const failed: string[] = []
  const start = Date.now()
  let budgetExhausted = false

  async function linkJobs(name: string, companyId: string) {
    await sb
      .from('jobs')
      .update({ company_id: companyId, updated_at: new Date().toISOString() })
      .eq('owner_id', ownerId)
      .eq('company_name', name)
      .is('company_id', null)
  }

  for (const [key, country] of candidates) {
    const name = byName.get(key)?.name ?? key
    const existing = byName.get(key)

    // Fast path: the company record already has a website — just link jobs.
    // No web lookups, never blocked by MAX_PER_RUN, still budgeted by time.
    if (existing?.website) {
      if (Date.now() - start > TIME_BUDGET_MS) {
        budgetExhausted = true
        break
      }
      await linkJobs(name, existing.id)
      linked.push(name)
      continue
    }

    if (budgetExhausted || resolved.length + failed.length >= MAX_PER_RUN) break
    if (Date.now() - start > TIME_BUDGET_MS) {
      budgetExhausted = true
      break
    }
    try {
      const website = await resolveCompanyWebsite(name, country, { useAi: false })
      let companyId = existing?.id ?? null

      if (website) {
        if (existing) {
          await sb
            .from('companies')
            .update({ website, country: country ?? existing.country, updated_at: new Date().toISOString() })
            .eq('id', existing.id)
          companyId = existing.id
        } else {
          const { data: created, error } = await sb
            .from('companies')
            .upsert(
              {
                owner_id: ownerId,
                name,
                website,
                country,
                notes: 'Resolved via free web lookup.',
              },
              { onConflict: 'owner_id,name' },
            )
            .select('id')
            .maybeSingle()
          if (error) throw error
          companyId = created?.id ?? null
          if (companyId) byName.set(key, { id: companyId, name, website, country })
        }
        resolved.push(name)
      } else {
        failed.push(name)
      }

      if (companyId) {
        await linkJobs(name, companyId)
        linked.push(name)
      }
    } catch (err) {
      console.error(`resolve-companies: ${name}`, errMsg(err))
      failed.push(name)
    }
    await sleep(300) // polite pacing (Wikidata throttles)
  }

  return { ownerId, resolved: resolved.length, linked: linked.length, failed: failed.length }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  const user = await getUserFromRequest(req)
  if (!user && !isScheduledRequest(req)) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: corsHeaders })
  }
  try {
    const sb = getSupabaseAdmin()

    let ownerIds: string[] = []
    if (user) {
      ownerIds = [user.id]
    } else {
      const [{ data: profiles }, { data: configs }] = await Promise.all([
        sb.from('candidate_profile').select('owner_id'),
        sb.from('app_config').select('owner_id'),
      ])
      ownerIds = [
        ...new Set([
          ...((profiles ?? []) as Array<{ owner_id: string }>).map((p) => p.owner_id),
          ...((configs ?? []) as Array<{ owner_id: string }>).map((c) => c.owner_id),
        ]),
      ]
    }

    const results = []
    for (const ownerId of ownerIds) {
      results.push(await resolveOwner(sb, ownerId))
    }

    return new Response(JSON.stringify(results), {
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: errMsg(err) }), { status: 500, headers: corsHeaders })
  }
})
