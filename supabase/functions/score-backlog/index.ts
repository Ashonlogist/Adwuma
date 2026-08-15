// Scheduled scoring backlog drainer. Ingestion adds jobs as "pending"; scoring
// happens on a schedule that can lag behind. This function clears the backlog
// in large, AI-sized batches every few hours so the feed is always scored —
// and re-scores nothing already marked done. Free-tier friendly: batches of 30
// per call, and failures keep jobs "pending" for the next run.

import { getSupabaseAdmin } from '../_shared/supabase.ts'
import { scorePendingJobsSafe } from '../_shared/ranking.ts'
import { isScheduledRequest } from '../_shared/guard.ts'
import { corsHeaders } from '../_shared/cors.ts'
import { errMsg } from '../_shared/ai.ts'

const MAX_PER_OWNER = 60

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (!isScheduledRequest(req)) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: corsHeaders })
  }
  try {
    const sb = getSupabaseAdmin()
    const { data: profiles } = await sb.from('candidate_profile').select('owner_id')
    const owners = [
      ...new Set(((profiles ?? []) as Array<{ owner_id: string }>).map((p) => p.owner_id)),
    ]

    const results: Array<{ ownerId: string; scored: number }> = []
    for (const ownerId of owners) {
      const scored = await scorePendingJobsSafe(ownerId, MAX_PER_OWNER)
      if (scored > 0) results.push({ ownerId, scored })
    }

    return new Response(JSON.stringify({ owners: results.length, scored: results.reduce((n, r) => n + r.scored, 0) }), {
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: errMsg(err) }), { status: 500, headers: corsHeaders })
  }
})
