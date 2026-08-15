// Shared ranking logic used by the HTTP rank-jobs function AND by the
// scheduled ingestion functions (so newly ingested jobs get scored right away).

import { callClaude, parseJsonArray, errMsg, sleep } from './ai.ts'
import { getSupabaseAdmin } from './supabase.ts'

export async function rankJobResults(
  profile: unknown,
  jobs: Array<{ id: string; title?: string; company_name?: string; location?: string | null; country?: string | null; description?: string | null; salary_min?: number | null }>,
): Promise<Array<{ job_id: string; score: number; rationale: string; visa: 'yes' | 'no' | 'unknown' }>> {
  const system = [
    'You are the relevance engine of Adwuma, a personal job-search assistant for one job seeker.',
    'Score each job 0-100 for how good a fit it is for the given candidate profile.',
    'Consider: direct skill and profession match, tools/software the candidate knows, target countries, visa/logistics, and how much the role uses the candidate\'s expertise.',
    'For EACH job also classify visa sponsorship from its description:',
    '"yes" if the employer sponsors, offers, arranges, covers or assists with a work visa or relocation, or lists a sponsorship-ready route (e.g. Tier 2, Skilled Worker, Certificate of Sponsorship).',
    '"no" if the ad explicitly requires existing right to work, a work permit, authorization, or says it will not sponsor.',
    '"unknown" if the ad gives no visa information at all.',
    'Do not guess — base it strictly on what the text says.',
    'Return ONLY valid JSON: an array of objects {"job_id": string, "score": number, "rationale": string, "visa": "yes"|"no"|"unknown"}.',
    'Keep every rationale to ONE short sentence (max 120 characters).',
    'No preamble, no markdown fences, nothing else.',
  ].join('\n')

  const limited = jobs.slice(0, 15)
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
        description: (j.description ?? '').slice(0, 1200),
        salary_min: j.salary_min,
      })),
      null,
      2,
    ),
  ].join('\n')

  const raw = await callClaude({ system, prompt, json: true, maxTokens: 4000 })
  let results: Array<{ job_id: string; score: number; rationale: string; visa?: string }>
  try {
    results = parseJsonArray<{ job_id: string; score: number; rationale: string; visa?: string }>(raw)
  } catch (err) {
    throw new Error(`${errMsg(err)} RAW=${JSON.stringify(raw.slice(0, 400))}`)
  }
  return results
    .filter((r) => r && typeof r.score === 'number')
    .map((r) => ({
      job_id: r.job_id,
      score: Math.max(0, Math.min(100, Math.round(r.score))),
      rationale: String(r.rationale ?? '').slice(0, 500),
      visa: (r.visa === 'yes' || r.visa === 'no' ? r.visa : 'unknown') as 'yes' | 'no' | 'unknown',
    }))
}

/** Splits an array into fixed-size chunks. */
function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

/**
 * Scores all newly-ingested (unscored, active) jobs for a given owner.
 * Processes in AI-sized batches so a run can clear far more than a single
 * prompt, and persists visa classification alongside the score. Jobs that the
 * model omits from its JSON (truncation, etc.) simply stay "pending" and are
 * retried on the next run.
 */
export async function scorePendingJobs(ownerId: string, maxJobs = 60): Promise<number> {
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
    .limit(maxJobs)
  if (!jobs || jobs.length === 0) return 0

  let scored = 0
  for (const batch of chunk(jobs, 15)) {
    const results = await rankJobResults(profile, batch)
    for (const r of results) {
      await sb
        .from('jobs')
        .update({
          relevance_score: r.score,
          relevance_rationale: r.rationale,
          relevance_status: 'scored',
          visa_flag: r.visa,
        })
        .eq('id', r.job_id)
        .eq('owner_id', ownerId)
    }
    scored += results.length
    // Free-tier providers (poolside:free, Gemini free) throttle per minute.
    // A short gap between batches lets a single run ride out the window.
    await sleep(1500)
  }
  return scored
}

/**
 * Like scorePendingJobs but never throws: if the AI provider is rate-limited or
 * unavailable, jobs simply stay "pending" and get scored on the next run.
 */
export async function scorePendingJobsSafe(ownerId: string, maxJobs = 60): Promise<number> {
  try {
    return await scorePendingJobs(ownerId, maxJobs)
  } catch (err) {
    console.error(`scorePendingJobs failed for ${ownerId}`, errMsg(err))
    return 0
  }
}
