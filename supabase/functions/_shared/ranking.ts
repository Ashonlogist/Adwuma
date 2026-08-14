// Shared ranking logic used by the HTTP rank-jobs function AND by the
// scheduled ingestion functions (so newly ingested jobs get scored right away).

import { callClaude, parseJson, errMsg } from './ai.ts'
import { getSupabaseAdmin } from './supabase.ts'

export async function rankJobResults(
  profile: unknown,
  jobs: Array<{ id: string; title?: string; company_name?: string; location?: string | null; country?: string | null; description?: string | null; salary_min?: number | null }>,
): Promise<Array<{ job_id: string; score: number; rationale: string }>> {
  const system = [
    'You are the relevance engine of Adwuma, a personal job-search assistant for one job seeker.',
    'Score each job 0-100 for how good a fit it is for the given candidate profile.',
    'Consider: direct skill and profession match, tools/software the candidate knows, target countries, visa/logistics, and how much the role uses the candidate\'s expertise.',
    'Return ONLY valid JSON: an array of objects {"job_id": string, "score": number, "rationale": string}.',
    'Keep every rationale to ONE short sentence (max 120 characters).',
    'No preamble, no markdown fences, nothing else.',
  ].join('\n')

  const limited = jobs.slice(0, 30)
  const prompt = [
    'CANDIDATE PROFILE:',
    JSON.stringify(profile, null, 2),
    '',
    'JOBS TO SCORE:',
    JSON.stringify(
      limited.map((j) => ({
        job_id: j.id,
        title: j.title,
        company: j.company_name,
        location: j.location,
        country: j.country,
        description: (j.description ?? '').slice(0, 800),
        salary_min: j.salary_min,
      })),
      null,
      2,
    ),
  ].join('\n')

  const raw = await callClaude({ system, prompt, json: true, maxTokens: 8192 })
  const results = parseJson<Array<{ job_id: string; score: number; rationale: string }>>(raw)
  return results
    .filter((r) => r && typeof r.score === 'number')
    .map((r) => ({
      job_id: r.job_id,
      score: Math.max(0, Math.min(100, Math.round(r.score))),
      rationale: String(r.rationale ?? '').slice(0, 500),
    }))
}

/** Scores all newly-ingested (unscored, active) jobs for a given owner. */
export async function scorePendingJobs(ownerId: string): Promise<number> {
  const sb = getSupabaseAdmin()
  const { data: profile } = await sb
    .from('candidate_profile')
    .select('*')
    .eq('owner_id', ownerId)
    .maybeSingle()
  if (!profile) return 0

  const { data: jobs } = await sb
    .from('jobs')
    .select('id,title,company_name,location,country,description,salary_min')
    .eq('owner_id', ownerId)
    .eq('relevance_status', 'pending')
    .eq('status', 'active')
    .limit(50)
  if (!jobs || jobs.length === 0) return 0

  const results = await rankJobResults(profile, jobs)
  for (const r of results) {
    await sb
      .from('jobs')
      .update({ relevance_score: r.score, relevance_rationale: r.rationale, relevance_status: 'scored' })
      .eq('id', r.job_id)
      .eq('owner_id', ownerId)
  }
  return results.length
}

/**
 * Like scorePendingJobs but never throws: if the AI provider is rate-limited or
 * unavailable, jobs simply stay "pending" and get scored on the next run.
 */
export async function scorePendingJobsSafe(ownerId: string): Promise<number> {
  try {
    return await scorePendingJobs(ownerId)
  } catch (err) {
    console.error(`scorePendingJobs failed for ${ownerId}`, errMsg(err))
    return 0
  }
}
