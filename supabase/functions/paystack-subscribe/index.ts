// Starts a one-time Adwuma Wura supporter payment for the signed-in user
// (MTN MoMo, card, or bank; GHS). Returns the hosted authorization URL the
// browser should redirect to. Paystack mobile money is one-time only, so there
// is no auto-renewing subscription: a successful payment grants a time window
// (set in paystack-webhook from the amount paid), and the user pays again when
// it lapses.
//
// Env: PAYSTACK_SECRET_KEY (sk_test_*/sk_live_*).

import { getSupabaseAdmin } from '../_shared/supabase.ts'
import { getUserFromRequest } from '../_shared/auth.ts'
import { corsHeaders } from '../_shared/cors.ts'
import { errMsg } from '../_shared/ai.ts'

const API = 'https://api.paystack.co'
const AMOUNT_PESEWAS = 500 // GHS 5 = 500 pesewas

async function paystackFetch(key: string, path: string, body?: Record<string, unknown>) {
  const res = await fetch(`${API}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${key}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.status === false) {
    throw new Error(`Paystack ${res.status}: ${JSON.stringify(data).slice(0, 300)}`)
  }
  return data.data
}

function isActive(sub: { status?: string; renews_at?: string | null } | null): boolean {
  if (!sub || sub.status !== 'active') return false
  if (sub.renews_at && new Date(sub.renews_at).getTime() <= Date.now()) return false
  return true
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  const user = await getUserFromRequest(req)
  if (!user) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: corsHeaders })
  }
  try {
    const sb = getSupabaseAdmin()
    const { data: existing } = await sb
      .from('subscriptions')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle()
    if (isActive(existing)) {
      return new Response(JSON.stringify({ already_active: true }), { headers: { ...corsHeaders, 'content-type': 'application/json' } })
    }

    const key = Deno.env.get('PAYSTACK_SECRET_KEY')
    if (!key) {
      return new Response(
        JSON.stringify({ error: 'Payments are not configured yet. Tell the admin to add PAYSTACK_SECRET_KEY.' }),
        { status: 503, headers: { ...corsHeaders, 'content-type': 'application/json' } },
      )
    }

    const { data: profile } = await sb.from('candidate_profile').select('email, full_name').eq('owner_id', user.id).maybeSingle()
    let email = profile?.email
    if (!email) {
      const authRes = await sb.auth.admin.getUserById(user.id)
      email = authRes.data.user?.email
    }
    if (!email) {
      return new Response(JSON.stringify({ error: 'no email on account' }), { status: 400, headers: { ...corsHeaders, 'content-type': 'application/json' } })
    }

    // Customer (used by the webhook to match a payment to this account).
    let customer
    try {
      customer = await paystackFetch(key, '/customer', { email, first_name: profile?.full_name })
    } catch {
      const list = await paystackFetch(key, `/customer?email=${encodeURIComponent(email)}`)
      customer = Array.isArray(list) ? list[0] : null
      if (!customer) throw new Error('could not create or find Paystack customer')
    }

    // One-time checkout: MoMo + card + bank. The customer pays on Paystack's
    // pages, then the webhook grants the time window.
    const init = await paystackFetch(key, '/transaction/initialize', {
      email,
      amount: AMOUNT_PESEWAS,
      currency: 'GHS',
      channels: ['card', 'bank', 'mobile_money'],
    })
    const authorizationUrl = init.authorization_url ?? null

    return new Response(
      JSON.stringify({ authorization_url: authorizationUrl }),
      { headers: { ...corsHeaders, 'content-type': 'application/json' } },
    )
  } catch (err) {
    return new Response(JSON.stringify({ error: errMsg(err) }), { status: 500, headers: { ...corsHeaders, 'content-type': 'application/json' } })
  }
})
