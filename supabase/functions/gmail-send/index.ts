// Sends an approved email draft from the user's own Gmail account via the
// Gmail API, then records the thread so the tracker can watch for replies.

import { corsHeaders } from '../_shared/cors.ts'
import { getSupabaseAdmin } from '../_shared/supabase.ts'
import { getUserFromRequest } from '../_shared/auth.ts'
import { ensureAccessToken, sendGmailMessage } from '../_shared/gmail.ts'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  const user = await getUserFromRequest(req)
  if (!user) return json({ error: 'Not signed in' }, 401)

  const body = (await req.json().catch(() => ({}))) as { application_id?: string }
  if (!body.application_id) return json({ error: 'application_id is required' }, 400)

  const sb = getSupabaseAdmin()
  const { data: app, error: appErr } = await sb
    .from('applications')
    .select('*, contact:contacts(email, name), job:jobs(title)')
    .eq('id', body.application_id)
    .eq('owner_id', user.id)
    .maybeSingle()
  if (appErr || !app) return json({ error: appErr?.message ?? 'Application not found' }, 404)

  if (app.channel !== 'email') return json({ error: 'Only email applications can be sent via Gmail.' }, 400)
  const email = (app.contact as { email?: string | null } | null)?.email
  if (!email) return json({ error: 'No email address for this contact.' }, 400)

  let tokens
  try {
    tokens = await ensureAccessToken(user.id)
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Gmail is not connected.' }, 400)
  }

  try {
    const sent = await sendGmailMessage(
      tokens.accessToken,
      email,
      app.draft_subject ?? '',
      app.draft_body,
      tokens.email,
    )
    const now = new Date().toISOString()
    const { error: updErr } = await sb
      .from('applications')
      .update({
        status: 'sent',
        sent_at: now,
        gmail_thread_id: sent.threadId,
        gmail_message_id: sent.id,
        last_updated_at: now,
      })
      .eq('id', app.id)
      .eq('owner_id', user.id)
    if (updErr) throw new Error(updErr.message)
    return json({ ok: true, threadId: sent.threadId, messageId: sent.id, to: email, from: tokens.email })
  } catch (err) {
    console.error('gmail-send failed', err instanceof Error ? err.message : err)
    return json({ error: err instanceof Error ? err.message : 'Gmail send failed.' }, 502)
  }
})
