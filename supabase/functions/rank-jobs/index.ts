import { rankJobResults } from '../_shared/ranking.ts'
import { corsHeaders } from '../_shared/cors.ts'
import { errMsg } from '../_shared/ai.ts'

// Batch relevance scoring for newly ingested jobs. Returns strict JSON:
// [{ job_id, score, rationale }].

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const { profile, jobs } = await req.json()
    if (!profile || !Array.isArray(jobs) || jobs.length === 0) {
      return new Response(JSON.stringify({ error: 'profile and jobs[] required' }), {
        status: 400,
        headers: corsHeaders,
      })
    }
    const clean = await rankJobResults(profile, jobs)
    return new Response(JSON.stringify(clean), {
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: errMsg(err) }), {
      status: 500,
      headers: corsHeaders,
    })
  }
})
