import { callClaude, errMsg } from '../_shared/ai.ts'
import { corsHeaders } from '../_shared/cors.ts'

// Drafts a polite follow-up for a sent-but-unanswered application.

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const { profile, application } = await req.json()
    if (!profile || !application) {
      return new Response(JSON.stringify({ error: 'profile and application required' }), { status: 400, headers: corsHeaders })
    }

    const system = [
      'You write a short, polite follow-up message for a repair technician job seeker.',
      'Keep it brief and warm. Reference the role/company. Include a single low-friction call to action.',
      `The original was sent via ${application.channel}. Match that channel's register:`,
      'email → has a subject line and a short signature.',
      'whatsapp, sms → conversational, no subject, no signature.',
      'linkedin, facebook, instagram → DM register, no subject, no signature.',
      'phone → a short call script for when they pick up, no subject, no signature.',
      'Return ONLY valid JSON: {"subject":string|null,"body":string}.',
    ].join('\n')

    const prompt = JSON.stringify(
      {
        candidate: { full_name: profile.full_name, phone: profile.phone },
        application: {
          job_title: application.job?.title ?? null,
          company: application.company?.name ?? null,
          contact: application.contact
            ? { name: application.contact.name, role_title: application.contact.role_title }
            : null,
          channel: application.channel,
          sent_at: application.sent_at,
        },
      },
      null,
      2,
    )

    const raw = await callClaude({ system, prompt, json: true, maxTokens: 700 })
    const parsed = JSON.parse(raw)
    return new Response(
      JSON.stringify({
        channel: application.channel,
        subject: parsed.subject ?? null,
        body: parsed.body ?? '',
      }),
      { headers: { ...corsHeaders, 'content-type': 'application/json' } },
    )
  } catch (err) {
    return new Response(JSON.stringify({ error: errMsg(err) }), { status: 500, headers: corsHeaders })
  }
})
