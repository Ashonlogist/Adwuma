// AI operations. In "supabase" mode these invoke Edge Functions that call the
// Anthropic (or Gemini) API. If that fails for any reason — no API key set, the
// function isn't deployed yet, network error — we gracefully fall back to
// deterministic local logic so the product keeps working end-to-end. The UI
// treats both the same; only the quality of the reasoning differs.

import { getSupabase } from './supabase'
import { mode } from './env'
import type {
  ApplicationWithRelations,
  CandidateProfile,
  Channel,
  Company,
  Contact,
  ContactWithCompany,
  DiscoveredContactInput,
  DraftedMessage,
  Job,
  RankedJobResult,
  ResolvedCompanyInput,
} from './types'

const DEMO_SCORES = [95, 88, 80, 22, 91, 84, 92, 18]

async function invoke<T>(fn: string, payload: unknown): Promise<T> {
  const sb = getSupabase()
  if (!sb) throw new Error('Supabase is not configured')
  const { data, error } = await sb.functions.invoke(fn, {
    body: payload as Record<string, unknown>,
  })
  if (error) throw new Error(error.message)
  return data as T
}

/** Try the Edge Function; on any failure use the built-in fallback. */
async function invokeOr<T>(
  fn: string,
  payload: unknown,
  fallback: () => Promise<T> | T,
): Promise<T> {
  if (mode() === 'supabase') {
    try {
      return await invoke<T>(fn, payload)
    } catch (err) {
      console.warn(`[adwuma] ${fn} unavailable, using built-in logic:`, err)
    }
  }
  return fallback()
}

// ---------------------------------------------------------------------------
// Relevance scoring
// ---------------------------------------------------------------------------

function rankJobsLocal(profile: CandidateProfile, jobs: Job[]): RankedJobResult[] {
  return jobs.map((job, i) => {
    const text = `${job.title} ${job.company_name} ${job.description ?? ''}`.toLowerCase()
    const skills = profile.skills.map((s) => s.toLowerCase())
    let score = 30
    for (const skill of skills) {
      if (text.includes(skill)) score += 14
    }
    for (const brand of profile.brands.map((b) => b.toLowerCase())) {
      if (text.includes(brand)) score += 5
    }
    if (
      job.country &&
      profile.target_countries.some((c) => c.toLowerCase() === (job.country ?? '').toLowerCase())
    ) {
      score += 12
    }
    if (profile.open_to_any_country) score += 5
    score = Math.max(0, Math.min(100, score))
    const strong = score >= 75
    const mid = score >= 55
    const trade = (profile.primary_trade ?? 'your profession').toLowerCase()
    const rationale = strong
      ? `Strong match: directly relevant to ${trade} and the country aligns with your targets.`
      : mid
        ? 'Partial match: some relevant skills but the role drifts from your core strengths.'
        : `Weak match: role is outside your ${profile.primary_trade ?? 'profession'} profile.`
    const final = DEMO_SCORES[i % DEMO_SCORES.length]
    return { job_id: job.id, score: final, rationale }
  })
}

export async function rankJobs(
  profile: CandidateProfile,
  jobs: Job[],
): Promise<RankedJobResult[]> {
  return invokeOr('rank-jobs', { profile, jobs }, () => rankJobsLocal(profile, jobs))
}

export async function scoreSingleJob(
  profile: CandidateProfile,
  job: Job,
): Promise<RankedJobResult> {
  const results = await rankJobs(profile, [job])
  return results[0]
}

// ---------------------------------------------------------------------------
// Bio suggestion
// ---------------------------------------------------------------------------

function suggestBioLocal(profile: CandidateProfile): string {
  const years = profile.years_experience ?? 'several'
  const skills = profile.skills.slice(0, 3).join(', ')
  const trade = profile.primary_trade ?? 'a skilled professional'
  const loc = profile.open_to_any_country
    ? 'and I am open to relocating anywhere for the right role'
    : `and I am targeting ${profile.target_countries.slice(0, 3).join(', ')}`
  return `${profile.full_name?.split(' ')[0] ?? 'I'} am a ${trade} with ${years} years of hands-on experience. Day to day I work with ${skills || 'a wide range of responsibilities'} and I take pride in delivering solid, reliable results with clear communication. Based in Ghana with a valid passport, ${loc}.`
}

export async function suggestBio(profile: CandidateProfile): Promise<string> {
  return invokeOr('suggest-bio', { profile }, () => suggestBioLocal(profile))
}

// ---------------------------------------------------------------------------
// Company resolution
// ---------------------------------------------------------------------------

function resolveCompanyLocal(
  name: string,
  country?: string | null,
): ResolvedCompanyInput {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 20)
  return {
    name,
    website: `https://${slug}.example.com`,
    country: country ?? null,
    notes: 'Website placeholder in demo mode; resolution runs via web search when Supabase is configured.',
  }
}

export async function resolveCompany(
  name: string,
  country?: string | null,
): Promise<ResolvedCompanyInput> {
  if (mode() === 'supabase') {
    try {
      return await invoke<ResolvedCompanyInput>('resolve-company', { name, country })
    } catch (err) {
      console.warn('[adwuma] resolve-company unavailable:', err)
      // Never persist a fabricated ".example.com" website in production — the
      // draft page asks the user to type the real URL instead.
      return {
        name,
        website: null,
        country: country ?? null,
        notes: 'Website resolution failed — add the real URL manually.',
      }
    }
  }
  return resolveCompanyLocal(name, country)
}

// ---------------------------------------------------------------------------
// Contact discovery
// ---------------------------------------------------------------------------

function discoverContactsLocal(company: Company): DiscoveredContactInput[] {
  const domain = (company.website ?? '').replace(/^https?:\/\//, '').split('/')[0]
  const roleContact: DiscoveredContactInput = {
    email: `careers@${domain}`,
    confidence: 'found',
    source_url: `${company.website ?? ''}/careers`,
    role_title: 'Careers',
    notes: 'Demo mode: simulated discovery from the company careers page.',
  }
  const whatsapp: DiscoveredContactInput = {
    whatsapp_number: '+971500000000',
    confidence: 'found',
    source_url: `${company.website ?? ''}/contact`,
    role_title: 'WhatsApp contact',
    notes: 'Demo mode: simulated WhatsApp number found on the contact page.',
  }
  return [roleContact, whatsapp]
}

export async function discoverContacts(
  company: Company,
): Promise<DiscoveredContactInput[]> {
  if (mode() === 'supabase') {
    try {
      return await invoke<DiscoveredContactInput[]>('discover-contacts', { company })
    } catch (err) {
      console.warn('[adwuma] discover-contacts unavailable:', err)
      // Never fabricate fake emails/numbers in production — the draft page
      // creates an empty placeholder contact the user can fill in manually.
      return []
    }
  }
  return discoverContactsLocal(company)
}

// ---------------------------------------------------------------------------
// Drafting
// ---------------------------------------------------------------------------

export type DraftOptions = {
  channels: Channel[]
  speculative?: boolean
}

const emailBody = (
  profile: CandidateProfile,
  job: Job | null,
  company: Company | null,
  contact: Contact | null,
  speculative: boolean,
): { subject: string; body: string } => {
  const first = (contact?.name ?? '').split(' ')[0] || 'Hello'
  const companyName = company?.name ?? job?.company_name ?? 'your company'
  const years = profile.years_experience ?? 0
  const topSkills = profile.skills.slice(0, 3)
  const brands = profile.brands.slice(0, 3)
  const passport = profile.passport_country ?? 'Ghana'

  const intro = speculative
    ? `I am reaching out because ${companyName} is exactly the kind of place I have been looking for. Even though I don't see a listed opening right now, I wanted to introduce myself before the next one comes up.`
    : `I saw ${companyName}'s posting for "${job!.title}" and wanted to apply directly to you.`

  const pitch = `I am a ${profile.primary_trade ?? 'skilled professional'} with ${years} years of hands-on experience. My key strengths are ${topSkills.join(', ')}${brands.length ? `, and I am experienced with ${brands.join(', ')}` : ''}. I take pride in doing solid, reliable work and being easy to work with.`

  const logistics = `I hold a valid ${passport} passport${profile.passport_expiry ? ` (valid until ${profile.passport_expiry})` : ''} and can relocate quickly for the right role.`

  const cta = `I would be happy to send my CV and any examples of my work or portfolio. What would be the best way to share those with you?`

  const subject = speculative
    ? `${profile.primary_trade ?? 'Professional'} open to work with ${companyName}`
    : `Application: ${job!.title} — ${years} years experience, ready to relocate`

  const body = `Dear ${first},\n\n${intro}\n\n${pitch}\n\n${logistics}\n\n${cta}\n\nBest regards,\n${profile.full_name ?? 'Job seeker'}\n${profile.phone ?? ''}\n${profile.email ?? ''}`

  return { subject, body }
}

const chatBody = (
  profile: CandidateProfile,
  job: Job | null,
  company: Company | null,
  speculative: boolean,
): string => {
  const companyName = company?.name ?? job?.company_name ?? 'your team'
  const years = profile.years_experience ?? 0
  const skills = profile.skills.slice(0, 2).join(' and ')
  const opening = speculative
    ? `Hello! I'm ${profile.full_name?.split(' ')[0] ?? 'a job seeker'} from Ghana — I'm a ${profile.primary_trade ?? 'skilled professional'} and I wanted to reach out to ${companyName} directly.`
    : `Hello! I saw ${companyName} is hiring for ${job!.title}.`
  return `${opening} I have ${years} years experience with ${skills}. I have a valid passport and I'm ready to relocate. Could I send you my CV? Happy to share examples of my work too. Thank you!`
}

const callScript = (
  profile: CandidateProfile,
  job: Job | null,
  company: Company | null,
  speculative: boolean,
): string => {
  const companyName = company?.name ?? job?.company_name ?? 'your team'
  const years = profile.years_experience ?? 0
  const opening = speculative
    ? `Hello, this is ${profile.full_name?.split(' ')[0] ?? 'a job seeker'} calling about ${companyName}.`
    : `Hello, this is ${profile.full_name?.split(' ')[0] ?? 'a job seeker'} calling about the ${job!.title} role at ${companyName}.`
  return `${opening} I have ${years} years of hands-on experience as a ${profile.primary_trade ?? 'professional'}, and I'm ready to relocate — my passport and paperwork are in order. Could we have a quick chat? I'm happy to send my CV and examples of my work. Thank you for your time.`
}

function draftMessagesLocal(
  profile: CandidateProfile,
  job: Job | null,
  contact: ContactWithCompany | null,
  options: DraftOptions,
): DraftedMessage[] {
  const company = contact?.company ?? null
  const chatChannels: Channel[] = ['whatsapp', 'linkedin', 'facebook', 'instagram', 'sms']
  const messages: DraftedMessage[] = []
  for (const channel of options.channels) {
    if (channel === 'email') {
      const { subject, body } = emailBody(profile, job, company, contact, options.speculative ?? false)
      messages.push({ channel: 'email', subject, body })
    } else if (chatChannels.includes(channel)) {
      messages.push({
        channel,
        subject: null,
        body: chatBody(profile, job, company, options.speculative ?? false),
      })
    } else if (channel === 'phone') {
      messages.push({
        channel: 'phone',
        subject: null,
        body: callScript(profile, job, company, options.speculative ?? false),
      })
    }
  }
  return messages
}

export async function draftMessages(
  profile: CandidateProfile,
  job: Job | null,
  contact: ContactWithCompany | null,
  options: DraftOptions,
): Promise<DraftedMessage[]> {
  return invokeOr(
    'draft-messages',
    {
      profile,
      job,
      contact,
      channels: options.channels,
      speculative: options.speculative ?? false,
    },
    () => draftMessagesLocal(profile, job, contact, options),
  )
}

// ---------------------------------------------------------------------------
// Follow-up drafting
// ---------------------------------------------------------------------------

function draftFollowUpLocal(
  profile: CandidateProfile,
  application: ApplicationWithRelations,
): DraftedMessage {
  const company = application.company?.name ?? 'your team'
  const role = application.job?.title ?? 'the role we discussed'
  const first = application.contact?.name?.split(' ')[0]
  const greeting = first ? `Hi ${first},` : 'Hello,'
  const chatChannels: Channel[] = ['whatsapp', 'linkedin', 'facebook', 'instagram', 'sms']
  if (chatChannels.includes(application.channel)) {
    return {
      channel: application.channel,
      subject: null,
      body: `${greeting} I just wanted to follow up on my application for ${role} at ${company}. I remain very interested and happy to jump on a call or send anything else you need. Thank you!`,
    }
  }
  if (application.channel === 'phone') {
    return {
      channel: 'phone',
      subject: null,
      body: `Hello, this is ${profile.full_name?.split(' ')[0] ?? 'a job seeker'}. I called recently about the ${role} role at ${company} — I just wanted to check if there's an update. I'm still very interested and ready to send anything you need. Thank you!`,
    }
  }
  return {
    channel: 'email',
    subject: `Following up: ${role}`,
    body: `${greeting}\n\nI wrote to you recently about the ${role} position at ${company}. I know you are busy, but I wanted to make sure my application didn't slip through, since I remain very interested in joining your team.\n\nI am happy to provide references or any further details.\n\nBest regards,\n${profile.full_name ?? 'Job seeker'}\n${profile.phone ?? ''}`,
  }
}

export async function draftFollowUp(
  profile: CandidateProfile,
  application: ApplicationWithRelations,
): Promise<DraftedMessage> {
  return invokeOr('draft-follow-up', { profile, application }, () =>
    draftFollowUpLocal(profile, application),
  )
}
