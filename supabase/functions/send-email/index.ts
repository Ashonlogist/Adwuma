// Platform emailing system: sends transactional notifications (welcome,
// subscription receipts, test) from Adwuma's own verified domain through
// Resend. Outreach to companies stays on the job seeker's own Gmail — this
// carries the platform's own messages only.
//
// verify_jwt = true: the browser calls it with the user's token, and other
// functions call it with the service-role key.

import { corsHeaders } from '../_shared/cors.ts'

const RESEND_URL = 'https://api.resend.com/emails'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function emailConfig(): { configured: boolean; from?: string; reason?: string } {
  const key = Deno.env.get('RESEND_API_KEY')
  const from = Deno.env.get('RESEND_FROM')
  if (!key) return { configured: false, reason: 'RESEND_API_KEY not set' }
  if (!from) return { configured: false, reason: 'RESEND_FROM not set' }
  return { configured: true, from }
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function layout(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html><body style="margin:0;padding:0;background:#f4f4f5;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e4e4e7;">
      <tr><td style="padding:24px 28px;background:#111827;">
        <div style="color:#ffffff;font-size:18px;font-weight:700;letter-spacing:.2px;">Adwuma</div>
        <div style="color:#9ca3af;font-size:12px;margin-top:2px;">Your job-search command center</div>
      </td></tr>
      <tr><td style="padding:28px;">
        <div style="font-size:16px;font-weight:600;color:#111827;">${esc(title)}</div>
        <div style="margin-top:14px;font-size:14px;line-height:1.6;color:#374151;">${bodyHtml}</div>
      </td></tr>
      <tr><td style="padding:18px 28px;border-top:1px solid #e4e4e7;font-size:12px;color:#71717a;">
        You're getting this because you use Adwuma. <a href="${esc('https://adwuma-wura.netlify.app')}" style="color:#111827;">adwuma-wura.netlify.app</a>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`
}

function renderTemplate(
  template: string,
  data: Record<string, unknown>,
): { subject: string; html: string } {
  const str = (k: string, fallback = ''): string =>
    String(data[k] ?? fallback)
  const date = (k: string): string => {
    const v = data[k]
    if (!v) return '—'
    try {
      return new Date(String(v)).toLocaleDateString('en-GB', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    } catch {
      return String(v)
    }
  }

  if (template === 'welcome') {
    const name = str('name').split(' ')[0] || 'there'
    return {
      subject: 'Welcome to Adwuma — let’s find your next job',
      html: layout(
        'Welcome aboard',
        `<p>Hi ${esc(name)},</p>
         <p>Your profile is live and the engines are running. Here's what happens next:</p>
         <ul style="margin:12px 0 0 0;padding-left:20px;">
           <li>New matching jobs are pulled in and scored for your profile.</li>
           <li>Only roles at companies we could verify get shown.</li>
           <li>Draft your outreach, review it, and send it — from your own Gmail.</li>
           <li>The Tracker follows your applications and flags follow-ups.</li>
         </ul>
         <p style="margin-top:16px;">Set up your profile to get the most out of it. Good luck — this is the year.</p>`,
      ),
    }
  }

  if (template === 'receipt') {
    const plan = str('plan', 'Adwuma Supporter')
    const amount = str('amount', 'GHS 5')
    const paid = date('paid_at')
    const renews = date('renews_at')
    return {
      subject: 'Payment received — Adwuma Supporter is active',
      html: layout(
        'Payment received',
        `<p>Thanks for supporting Adwuma. Here's your receipt:</p>
         <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin-top:8px;border:1px solid #e4e4e7;border-radius:8px;font-size:14px;">
           <tr><td style="padding:10px 14px;color:#71717a;">Plan</td><td style="padding:10px 14px;font-weight:600;">${esc(plan)}</td></tr>
           <tr><td style="padding:10px 14px;color:#71717a;border-top:1px solid #e4e4e7;">Amount</td><td style="padding:10px 14px;font-weight:600;border-top:1px solid #e4e4e7;">${esc(amount)}</td></tr>
           <tr><td style="padding:10px 14px;color:#71717a;border-top:1px solid #e4e4e7;">Paid</td><td style="padding:10px 14px;border-top:1px solid #e4e4e7;">${esc(paid)}</td></tr>
           <tr><td style="padding:10px 14px;color:#71717a;border-top:1px solid #e4e4e7;">Renews</td><td style="padding:10px 14px;border-top:1px solid #e4e4e7;">${esc(renews)}</td></tr>
         </table>
         <p style="margin-top:16px;">All features are unlocked until the next renewal. Cancel anytime from Paystack.</p>`,
      ),
    }
  }

  return {
    subject: 'Adwuma test email',
    html: layout('Test email', '<p>If you can read this, the platform email system is working.</p>'),
  }
}

async function sendViaResend(apiKey: string, from: string, to: string, subject: string, html: string): Promise<unknown> {
  const res = await fetch(RESEND_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from, to, subject, html }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const msg = (body as { message?: string }).message ?? `Resend HTTP ${res.status}`
    throw new Error(msg)
  }
  return body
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

  if (!cfg.configured) {
    return json({ ...cfg, error: cfg.reason ?? 'Platform email is not configured.' }, 503)
  }

  if (!body.to) return json({ error: 'to is required' }, 400)

  const { subject, html } = body.template
    ? renderTemplate(body.template, body.data ?? {})
    : { subject: body.subject ?? 'Adwuma', html: body.html ?? '' }

  try {
    const result = await sendViaResend(Deno.env.get('RESEND_API_KEY')!, cfg.from!, body.to, subject, html)
    return json({ ...cfg, ok: true, id: (result as { id?: string }).id ?? null })
  } catch (err) {
    console.error('send-email failed', err instanceof Error ? err.message : err)
    return json({ ...cfg, error: err instanceof Error ? err.message : 'Could not send email' }, 502)
  }
})
