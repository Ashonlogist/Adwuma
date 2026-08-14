// Watches sent email threads for replies and updates the tracker automatically.
// Runs on a schedule (all connected owners) and on demand (single owner, from
// the tracker's Refresh button). verify_jwt=false so the cron can call it.

import { corsHeaders } from '../_shared/cors.ts'
import { getSupabaseAdmin } from '../_shared/supabase.ts'
import { getUserFromRequest } from '../_shared/auth.ts'
import { isScheduledRequest } from '../_shared/guard.ts'
import { ensureAccessToken, fetchThreadMessages, findReply } from '../_shared/gmail.ts'

const MAX_THREADS_PER_RUN = 100

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

type GmailAccount = {
  owner_id: string
  email: string
}

type OpenApp = {
  id: string
  owner_id: string
  status: string
  sent_at: string | null
  gmail_thread_id: string | null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  const sb = getSupabaseAdmin()
  const scheduled = await isScheduledRequest(req)
  const user = await getUserFromRequest(req)

  let owners: string[]
  if (user && !scheduled) {
    owners = [user.id]
  } else if (scheduled) {
    const { data: accounts, error } = await sb
      .from('gmail_accounts')
      .select('owner_id, email')
      .limit(50) as { data: GmailAccount[] | null; error: { message?: string } | null }
    if (error) return json({ error: error.message ?? 'Failed to load Gmail connections' }, 500)
    owners = (accounts ?? []).map((a) => a.owner_id)
  } else {
    return json({ error: 'Not authorized' }, 401)
  }

  let checked = 0
  let updated = 0
  const details: string[] = []

  for (const ownerId of owners) {
    let tokens
    try {
      tokens = await ensureAccessToken(ownerId)
    } catch {
      continue // broken/expired connection — try again next run
    }

    const { data: apps, error } = await sb
      .from('applications')
      .select('id, owner_id, status, sent_at, gmail_thread_id')
      .eq('owner_id', ownerId)
      .in('status', ['sent', 'no_response'])
      .not('gmail_thread_id', 'is', null)
      .order('sent_at', { ascending: false })
      .limit(MAX_THREADS_PER_RUN - checked) as { data: OpenApp[] | null; error: { message?: string } | null }
    if (error || !apps) continue

    for (const app of apps) {
      if (checked >= MAX_THREADS_PER_RUN) break
      checked++
      if (!app.gmail_thread_id) continue
      try {
        const messages = await fetchThreadMessages(tokens.accessToken, app.gmail_thread_id)
        const reply = findReply(messages, tokens.email)
        if (!reply) continue
        const now = new Date().toISOString()
        const { error: updErr } = await sb
          .from('applications')
          .update({
            status: 'replied',
            last_reply_at: reply.date,
            last_reply_snippet: reply.snippet,
            last_updated_at: now,
          })
          .eq('id', app.id)
          .eq('owner_id', ownerId)
        if (!updErr) {
          updated++
          details.push(`${app.id} ← ${reply.from}`)
        }
      } catch {
        // transient Gmail error on one thread — keep going
      }
    }
  }

  return json({ ok: true, checked, updated, details: details.slice(0, 20) })
})
