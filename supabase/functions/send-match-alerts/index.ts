// New-match digest: after jobs are scored, email each user a summary of the
// roles newly found for their profile ("we found N new job matches for you").
// Runs on a daily schedule; also callable on demand for the signed-in user.
// verify_jwt=false so the cron can call it; user calls carry their own JWT.

import { corsHeaders } from '../_shared/cors.ts'
import { getSupabaseAdmin } from '../_shared/supabase.ts'
import { getUserFromRequest } from '../_shared/auth.ts'
import { isScheduledRequest } from '../_shared/guard.ts'
import { sendTemplate, type MatchItem } from '../_shared/platform-email.ts'

const MAX_MATCHES_PER_DIGEST = 10
const EPOCH = '1970-01-01T00:00:00.000Z'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

type Profile = {
  owner_id: string
  email: string | null
  full_name: string | null
  last_match_alert_at: string | null
}

type JobRow = {
  id: string
  title: string
  company_name: string | null
  location: string | null
  country: string | null
  salary_min: number | null
  salary_max: number | null
  salary_currency: string | null
  relevance_score: number
  source_url: string | null
}

async function digestForOwner(sb: ReturnType<typeof getSupabaseAdmin>, ownerId: string): Promise<boolean> {
  // select('*') so the digest still runs before the last_match_alert_at column
  // exists (falling back to "everything scored is new" for the first email).
  const { data: profile, error: pErr } = await sb
    .from('candidate_profile')
    .select('*')
    .eq('owner_id', ownerId)
    .maybeSingle() as { data: Profile | null; error: { message?: string } | null }
  if (pErr || !profile) return false
  if (!profile.email) return false

  const since = profile.last_match_alert_at ?? EPOCH

  const { data: config } = await sb
    .from('app_config')
    .select('relevance_threshold')
    .eq('owner_id', ownerId)
    .maybeSingle() as { data: { relevance_threshold: number | null } | null }
  const threshold = config?.relevance_threshold ?? 50

  const { data: jobs, error: jErr } = await sb
    .from('jobs')
    .select('id,title,company_name,location,country,salary_min,salary_max,salary_currency,relevance_score,source_url')
    .eq('owner_id', ownerId)
    .eq('relevance_status', 'scored')
    .eq('status', 'active')
    .gte('relevance_score', threshold)
    .gt('updated_at', since)
    .order('relevance_score', { ascending: false })
    .limit(MAX_MATCHES_PER_DIGEST) as { data: JobRow[] | null; error: { message?: string } | null }
  if (jErr || !jobs || jobs.length === 0) return false

  const matches: MatchItem[] = jobs.map((j) => ({
    title: j.title,
    company: j.company_name,
    location: j.location,
    country: j.country,
    salary_min: j.salary_min,
    salary_max: j.salary_max,
    salary_currency: j.salary_currency,
    score: j.relevance_score,
    url: j.source_url ?? null,
  }))

  try {
    await sendTemplate(profile.email, 'matches', {
      name: profile.full_name ?? '',
      matches,
    })
  } catch (err) {
    console.error(`match digest to ${profile.email} failed`, err instanceof Error ? err.message : err)
    return false
  }

  // Only advance the cursor after a successful send, so nothing is skipped.
  const { error: uErr } = await sb
    .from('candidate_profile')
    .update({ last_match_alert_at: new Date().toISOString() })
    .eq('owner_id', ownerId)
  if (uErr) console.error(`last_match_alert_at update failed for ${ownerId}`, uErr.message)

  return true
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const sb = getSupabaseAdmin()
  const scheduled = await isScheduledRequest(req)
  const user = await getUserFromRequest(req)

  let owners: string[]
  if (user && !scheduled) {
    owners = [user.id]
  } else if (scheduled) {
    const { data: rows } = await sb
      .from('candidate_profile')
      .select('owner_id')
      .not('email', 'is', null)
      .limit(200) as { data: Array<{ owner_id: string }> | null }
    owners = (rows ?? []).map((r) => r.owner_id)
  } else {
    return json({ error: 'Not authorized' }, 401)
  }

  let sent = 0
  const details: string[] = []
  for (const ownerId of owners) {
    const ok = await digestForOwner(sb, ownerId)
    if (ok) {
      sent++
      details.push(ownerId)
    }
  }
  return json({ ok: true, sent, ownersChecked: owners.length, details: details.slice(0, 20) })
})
