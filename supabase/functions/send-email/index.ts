// Platform emailing system: sends transactional notifications (welcome,
// subscription receipts, job-match digests, test) from Adwuma's own verified
// domain through Resend. Outreach to companies stays on the job seeker's own
// Gmail — this carries the platform's own messages only.
//
// verify_jwt = true: the browser calls it with the user's token, and other
// functions call it with the service-role key.

import { corsHeaders } from '../_shared/cors.ts'
import { emailConfig, renderTemplate, sendViaResend } from '../_shared/platform-email.ts'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const cfg = emailConfig()

  const body = (await req.json().catch(() => ({}))) as {
    action?: string
    to?: string
    template?: string
    data?: Record<string, unknown>
    subject?: string
    html?: string
  }

  // Status probe — no email sent.
  if (body.action === 'status') {
    return json(cfg)
  }

  if (!cfg.configured || !cfg.from) {
    return json({ ...cfg, error: cfg.reason ?? 'Platform email is not configured.' }, 503)
  }

  if (!body.to) return json({ error: 'to is required' }, 400)

  const { subject, html } = body.template
    ? renderTemplate(body.template, body.data ?? {})
    : { subject: body.subject ?? 'Adwuma', html: body.html ?? '' }

  try {
    const result = await sendViaResend(Deno.env.get('RESEND_API_KEY')!, cfg.from, body.to, subject, html)
    return json({ ...cfg, ok: true, id: (result as { id?: string }).id ?? null })
  } catch (err) {
    console.error('send-email failed', err instanceof Error ? err.message : err)
    return json({ ...cfg, error: err instanceof Error ? err.message : 'Could not send email' }, 502)
  }
})
