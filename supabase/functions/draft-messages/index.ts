import { callClaude, parseJsonArray, errMsg } from '../_shared/ai.ts'
import { corsHeaders } from '../_shared/cors.ts'

// Drafts outreach for a job+contact pair. Returns strict JSON:
// [{ channel: "email"|"whatsapp", subject: string|null, body: string }].

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const { profile, job, contact, channels, speculative } = await req.json()
    if (!profile) return new Response(JSON.stringify({ error: 'profile required' }), { status: 400, headers: corsHeaders })
    if (!Array.isArray(channels) || channels.length === 0) {
      return new Response(JSON.stringify({ error: 'channels required' }), { status: 400, headers: corsHeaders })
    }

    const system = [
      'You write outreach messages for Adwuma, a personal job-search assistant.',
      'You write for ONE real job seeker described in the candidate profile below — use their actual profession, skills and experience, never a preset persona.',
      'Style: short, specific, human. Real words, not corporate boilerplate. Never invent experience, certifications, or facts not present in the candidate profile.',
      'Refer to the actual role and company by name. Use the contact name/role if provided, else address the team.',
      'Anchor the message in 2-3 concrete specifics from the job description or the company website — a specific duty, tool or detail — so it reads like a genuine application, not a template.',
      'Keep emails under ~120 words, WhatsApp/DM under ~60 words.',
      'End with one low-friction call to action (e.g. "happy to send my CV or portfolio").',
      'Channel guidance — write exactly one message per requested channel:',
      'email → a strong subject line and a short signature block.',
      'whatsapp → noticeably short and conversational, NO subject, no signature.',
      'sms → short text-message register, NO subject, no signature.',
      'linkedin → professional and slightly formal DM register, NO subject, no signature; mention you found their company page/profile if one was given.',
      'facebook → warm, casual DM register, NO subject, no signature.',
      'instagram → very short, casual DM register, NO subject, no signature.',
      'phone → a short call script of what to say when they pick up, NO subject, no signature.',
      `Return ONLY valid JSON: an array of objects {"channel":"email"|"whatsapp"|"linkedin"|"facebook"|"instagram"|"sms"|"phone","subject":string|null,"body":string}.`,
      'No preamble, no markdown fences.',
    ].join('\n')

    const prompt = [
      'CANDIDATE PROFILE:',
      JSON.stringify(
        {
          full_name: profile.full_name,
          bio: profile.bio,
          primary_trade: profile.primary_trade,
          skills: profile.skills,
          brands: profile.brands,
          years_experience: profile.years_experience,
          certifications: profile.certifications,
          languages: profile.languages,
          passport_country: profile.passport_country,
          passport_expiry: profile.passport_expiry,
          relocation_timeline: profile.relocation_timeline,
          target_countries: profile.target_countries,
          portfolio: profile.portfolio,
          phone: profile.phone,
          email: profile.email,
        },
        null,
        2,
      ),
      '',
      'JOB:',
      job
        ? JSON.stringify({
            title: job.title,
            company_name: job.company_name,
            location: job.location,
            country: job.country,
            description: (job.description ?? '').slice(0, 1200),
            salary_min: job.salary_min,
            company_website: job.company?.website ?? null,
            company_notes: (job.company?.notes ?? '').slice(0, 400) || null,
          }, null, 2)
        : 'null (no listed opening — SPECULATIVE outreach to the company)',
      '',
      'CONTACT:',
      contact
        ? JSON.stringify({ name: contact.name, role_title: contact.role_title, confidence: contact.confidence, source: contact.source_url }, null, 2)
        : 'null',
      '',
      'CHANNELS REQUESTED:',
      channels.join(', '),
      'CONTACT CHANNELS:',
      contact
        ? JSON.stringify(
            {
              email: contact.email ?? null,
              whatsapp_number: contact.whatsapp_number ?? null,
              linkedin_url: contact.linkedin_url ?? null,
              facebook_url: contact.facebook_url ?? null,
              instagram_url: contact.instagram_url ?? null,
            },
            null,
            2,
          )
        : 'null',
      speculative ? 'MODE: speculative outreach (no open role; introduce the candidate proactively).' : 'MODE: application for a listed role.',
    ].join('\n')

    const raw = await callClaude({ system, prompt, json: true, maxTokens: 4096 })
    const results = parseJsonArray<{ channel: string; subject: string | null; body: string }>(raw)
    const allowed = ['email', 'whatsapp', 'linkedin', 'facebook', 'instagram', 'sms', 'phone']
    const clean = results
      .filter((r) => r && r.body)
      .filter((r) => channels.includes(r.channel) && allowed.includes(r.channel))
      .map((r) => ({
        channel: r.channel,
        subject: r.channel === 'email' ? r.subject ?? null : null,
        body: r.body,
      }))

    return new Response(JSON.stringify(clean), {
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: errMsg(err) }), { status: 500, headers: corsHeaders })
  }
})
