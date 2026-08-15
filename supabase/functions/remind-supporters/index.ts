// Renewal reminders: with one-time payments (no auto-renewal), supporters need
// a nudge when their paid window is about to lapse and after it has lapsed.
// Runs on a daily schedule; verifies the cron secret. Marks expired rows so
// admin views and gating stay accurate.
//
// Env: none beyond the standard SUPABASE_* secrets (RESEND_* used via
// sendTemplate; skipped gracefully if unconfigured).

import { corsHeaders } from '../_shared/cors.ts'
import { getSupabaseAdmin } from '../_shared/supabase.ts'
import { isScheduledRequest } from '../_shared/guard.ts'
import { sendTemplate } from '../_shared/platform-email.ts'

const REMIND_DAYS_AHEAD = 3
const MIN_GAP_MS = 24 * 60 * 60 * 1000 // don't email the same person more than once/day

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

type SubRow = {
  id: string
  user_id: string
  provider_email: string | null
  renews_at: string | null
  last_reminder_at: string | null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  const scheduled = await isScheduledRequest(req)
  if (!scheduled) return json({ error: 'Not authorized' }, 401)

  const sb = getSupabaseAdmin()
  const now = Date.now()
  const horizon = now + REMIND_DAYS_AHEAD * 86_400_000

  const { data: subs, error: subErr } = await sb
    .from('subscriptions')
    .select('id,user_id,provider_email,renews_at,last_reminder_at')
    .eq('status', 'active')
    .not('renews_at', 'is', null) as { data: SubRow[] | null; error: { message?: string } | null }
  if (subErr) throw new Error(subErr.message)

  let reminded = 0
  let expired = 0
  const details: string[] = []

  for (const sub of subs ?? []) {
    const expires = sub.renews_at ? new Date(sub.renews_at).getTime() : NaN

    // Window already passed -> mark expired, nudge once.
    if (!Number.isNaN(expires) && expires < now) {
      const last = sub.last_reminder_at ? new Date(sub.last_reminder_at).getTime() : 0
      if (now - last < MIN_GAP_MS) continue
      await sb.from('subscriptions').update({ status: 'expired' }).eq('id', sub.id)
      expired++

      const email = sub.provider_email ?? (await emailFor(sb, sub.user_id))
      if (!email) continue
      try {
        await sendTemplate(email, 'reminder', { expired: true, expires_at: sub.renews_at })
        await sb.from('subscriptions').update({ last_reminder_at: new Date().toISOString() }).eq('id', sub.id)
        reminded++
        details.push(`${email} (expired)`)
      } catch (err) {
        console.error(`expired reminder to ${email} failed`, err instanceof Error ? err.message : err)
      }
      continue
    }

    // Approaching the end -> nudge.
    if (!Number.isNaN(expires) && expires <= horizon) {
      const last = sub.last_reminder_at ? new Date(sub.last_reminder_at).getTime() : 0
      if (now - last < MIN_GAP_MS) continue

      const email = sub.provider_email ?? (await emailFor(sb, sub.user_id))
      if (!email) continue
      try {
        await sendTemplate(email, 'reminder', { expired: false, expires_at: sub.renews_at })
        await sb.from('subscriptions').update({ last_reminder_at: new Date().toISOString() }).eq('id', sub.id)
        reminded++
        details.push(`${email} (ends ${new Date(expires).toISOString().slice(0, 10)})`)
      } catch (err) {
        console.error(`expiry reminder to ${email} failed`, err instanceof Error ? err.message : err)
      }
    }
  }

  return json({ ok: true, reminded, expired, details: details.slice(0, 20) })
})

async function emailFor(sb: ReturnType<typeof getSupabaseAdmin>, userId: string): Promise<string | null> {
  const { data: profile } = await sb
    .from('candidate_profile')
    .select('email')
    .eq('owner_id', userId)
    .maybeSingle() as { data: { email: string | null } | null }
  if (profile?.email) return profile.email
  const authRes = await sb.auth.admin.getUserById(userId)
  return authRes.data.user?.email ?? null
}
