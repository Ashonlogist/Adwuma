import { callClaude, parseJson, errMsg } from '../_shared/ai.ts'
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
      'You write for ONE real job seeker: a repair technician (phones, laptops, appliances) with a valid Ghanaian passport, willing to relocate.',
      'Style: short, specific, human. Real words, not corporate boilerplate. Never invent experience, certifications, or facts not present in the candidate profile.',
      'Refer to the actual role and company by name. Use the contact name/role if provided, else address the team.',
      'End with one low-friction call to action (e.g. "happy to send my CV or repair photos").',
      'For email: include a strong subject line and a signature block. Plain text, no markdown.',
      'For WhatsApp: noticeably shorter and more conversational, NO subject, no signature needed.',
      'Return ONLY valid JSON: an array of objects {"channel":"email"|"whatsapp","subject":string|null,"body":string}.',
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
      job ? JSON.stringify({ title: job.title, company_name: job.company_name, location: job.location, country: job.country, description: (job.description ?? '').slice(0, 1200), salary_min: job.salary_min }, null, 2) : 'null (no listed opening — SPECULATIVE outreach to the company)',
      '',
      'CONTACT:',
      contact
        ? JSON.stringify({ name: contact.name, role_title: contact.role_title, confidence: contact.confidence, source: contact.source_url }, null, 2)
        : 'null',
      '',
      `CHANNELS REQUESTED: ${channels.join(', ')}`,
      speculative ? 'MODE: speculative outreach (no open role; introduce the candidate proactively).' : 'MODE: application for a listed role.',
    ].join('\n')

    const raw = await callClaude({ system, prompt, json: true, maxTokens: 2048 })
    const results = parseJson<Array<{ channel: string; subject: string | null; body: string }>>(raw)
    const clean = results
      .filter((r) => r && r.body)
      .filter((r) => channels.includes(r.channel as 'email' | 'whatsapp'))
      .map((r) => ({
        channel: r.channel as 'email' | 'whatsapp',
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
