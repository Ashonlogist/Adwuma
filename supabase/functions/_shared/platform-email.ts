// Shared platform-email helpers: Resend configuration, template rendering, and
// sending. Used by the HTTP send-email function AND by send-match-alerts so
// the platform's mail (from the owner's domain) stays in one place.

const RESEND_URL = 'https://api.resend.com/emails'

export function emailConfig(): { configured: boolean; from?: string; reason?: string } {
  const key = Deno.env.get('RESEND_API_KEY')
  const from = Deno.env.get('RESEND_FROM')
  if (!key) return { configured: false, reason: 'RESEND_API_KEY not set' }
  if (!from) return { configured: false, reason: 'RESEND_FROM not set' }
  return { configured: true, from }
}

function esc(s: string): string {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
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
        You're getting this because you use Adwuma. <a href="https://adwuma-wura.ashonlogist.website" style="color:#111827;">adwuma-wura.ashonlogist.website</a>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`
}

function fmtDate(v: unknown): string {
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

function fmtSalary(min?: number | null, max?: number | null, currency?: string | null): string {
  if (min == null && max == null) return ''
  const cur = (currency ?? 'GHS').toUpperCase()
  if (min != null && max != null) return `${cur} ${min.toLocaleString('en-GB')}–${max.toLocaleString('en-GB')}`
  if (min != null) return `${cur} ${min.toLocaleString('en-GB')}+`
  return `${cur} ${max!.toLocaleString('en-GB')}`
}

export type MatchItem = {
  title: string
  company?: string | null
  location?: string | null
  country?: string | null
  salary_min?: number | null
  salary_max?: number | null
  salary_currency?: string | null
  score: number
  url?: string | null
}

export function renderTemplate(
  template: string,
  data: Record<string, unknown>,
): { subject: string; html: string } {
  const str = (k: string, fallback = ''): string => String(data[k] ?? fallback)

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
    const paid = fmtDate(data.paid_at)
    const renews = fmtDate(data.renews_at)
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
          <p style="margin-top:16px;">Your Supporter window runs until the date above — no auto-renewal. When it lapses, pay once again to unlock the same features.</p>`,
      ),
    }
  }

  if (template === 'reminder') {
    const name = str('name').split(' ')[0] || 'there'
    const expired = Boolean(data.expired)
    const expires = fmtDate(data.expires_at)
    const expiresLine = expired
      ? `<p>Your Supporter window ended on <strong>${esc(expires)}</strong>, so Premium features are paused.</p>`
      : `<p>Your Supporter window ends on <strong>${esc(expires)}</strong> — that's only a few days away.</p>`
    return {
      subject: expired ? 'Your Adwuma Supporter window has ended' : 'Your Adwuma Supporter window ends soon',
      html: layout(
        expired ? 'Your Supporter access has ended' : 'Your Supporter access ends soon',
        `<p>Hi ${esc(name)},</p>
         ${expiresLine}
         <p>One GHS 5 payment restores 30 days of Premium — AI relevance scoring, auto-ingestion, and outreach drafts. Pay by MTN MoMo or card in under a minute.</p>
         <p style="margin-top:16px;">
           <a href="https://adwuma-wura.ashonlogist.website/jobs" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;border-radius:8px;text-decoration:none;font-weight:600;">${expired ? 'Restore Premium — GHS 5' : 'Top up now — GHS 5'}</a>
         </p>
         <p style="font-size:12px;color:#71717a;margin-top:12px;">No auto-renewal — you only pay when you want Premium.</p>`,
      ),
    }
  }

  if (template === 'matches') {
    const name = str('name').split(' ')[0] || 'there'
    const matches = (Array.isArray(data.matches) ? data.matches : []) as MatchItem[]
    const rows = matches
      .slice(0, 10)
      .map((m) => {
        const line = [m.company, m.location, m.country].filter(Boolean).join(' · ')
        const salary = fmtSalary(m.salary_min, m.salary_max, m.salary_currency)
        return `<tr>
          <td style="padding:12px 14px;border-top:1px solid #e4e4e7;">
            <a href="${esc(m.url ?? 'https://adwuma-wura.ashonlogist.website/jobs')}" style="color:#111827;font-weight:600;text-decoration:none;">${esc(m.title)}</a>
            ${line ? `<div style="font-size:12px;color:#71717a;margin-top:2px;">${esc(line)}</div>` : ''}
            ${salary ? `<div style="font-size:12px;color:#71717a;">${esc(salary)}</div>` : ''}
          </td>
          <td style="padding:12px 14px;border-top:1px solid #e4e4e7;text-align:right;white-space:nowrap;">
            <span style="display:inline-block;padding:2px 8px;border-radius:999px;background:${m.score >= 75 ? '#dcfce7' : m.score >= 50 ? '#fef3c7' : '#ffe4e6'};color:#111827;font-size:12px;font-weight:600;">${m.score}/100</span>
          </td>
        </tr>`
      })
      .join('')
    const count = matches.length
    return {
      subject: count === 1 ? '1 new job match for you on Adwuma' : `${count} new job matches for you on Adwuma`,
      html: layout(
        count === 1 ? 'A new job matches your profile' : `${count} new jobs match your profile`,
        `<p>Hi ${esc(name)},</p>
         <p>We found new roles that match your skills and targets:</p>
         <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin-top:8px;border:1px solid #e4e4e7;border-radius:8px;font-size:14px;border-collapse:collapse;">
           ${rows}
         </table>
         <p style="margin-top:16px;">
            <a href="https://adwuma-wura.ashonlogist.website/jobs" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;border-radius:8px;text-decoration:none;font-weight:600;">Open the job feed</a>
         </p>
         <p style="font-size:12px;color:#71717a;margin-top:12px;">Only roles at companies we could verify are shown. Draft your outreach from the feed — we handle the wording.</p>`,
      ),
    }
  }

  return {
    subject: 'Adwuma test email',
    html: layout('Test email', '<p>If you can read this, the platform email system is working.</p>'),
  }
}

export async function sendViaResend(
  apiKey: string,
  from: string,
  to: string,
  subject: string,
  html: string,
): Promise<unknown> {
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

/** Loads config + renders + sends a named template. Throws if not configured. */
export async function sendTemplate(to: string, template: string, data: Record<string, unknown>): Promise<string> {
  const cfg = emailConfig()
  if (!cfg.configured || !cfg.from) throw new Error(cfg.reason ?? 'Platform email is not configured.')
  const { subject, html } = renderTemplate(template, data)
  const result = (await sendViaResend(Deno.env.get('RESEND_API_KEY')!, cfg.from, to, subject, html)) as {
    id?: string
  }
  return result.id ?? ''
}
