// Paystack webhook: confirms payments/subscriptions and updates the user's
// subscription row so the client's gating sees an active subscription.
// Signature-verified (HMAC-SHA512 of the raw body with PAYSTACK_WEBHOOK_SECRET).
//
// Point Paystack's webhook at:
//   https://<project>.supabase.co/functions/v1/paystack-webhook
//
// Env: PAYSTACK_WEBHOOK_SECRET (from the Paystack dashboard).

import { getSupabaseAdmin } from '../_shared/supabase.ts'
import { errMsg } from '../_shared/ai.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

/** Best-effort receipt via the platform emailing system — never blocks the webhook. */
async function notifyReceipt(email: string, d: Record<string, any>, subscription: Record<string, any>) {
  try {
    const base = Deno.env.get('SUPABASE_URL')
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!base || !key) return
    const payload = {
      to: email,
      template: 'receipt',
      data: {
        plan: 'Adwuma Supporter — GHS 5/mo',
        amount: d.currency && d.amount
          ? `${d.currency} ${(Number(d.amount) / 100).toLocaleString('en-GB')}`
          : 'GHS 5',
        paid_at: d.paid_at ?? null,
        renews_at: subscription.next_payment_date ?? null,
      },
    }
    await fetch(`${base}/functions/v1/send-email`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  } catch (err) {
    console.error('receipt notification failed', errMsg(err))
  }
}

async function verifySignature(rawBody: string, header: string | null): Promise<boolean> {
  if (!header) return false
  const secret = Deno.env.get('PAYSTACK_WEBHOOK_SECRET')
  if (!secret) return false
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(rawBody))
  const hex = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
  return hex === header
}

function monthFrom(iso: string | null): string {
  const d = iso ? new Date(iso) : new Date()
  d.setMonth(d.getMonth() + 1)
  return d.toISOString()
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  const rawBody = await req.text()
  const ok = await verifySignature(rawBody, req.headers.get('x-paystack-signature'))
  if (!ok) {
    return new Response(JSON.stringify({ error: 'invalid signature' }), { status: 401, headers: corsHeaders })
  }

  let event: { event?: string; data?: Record<string, any> }
  try {
    event = JSON.parse(rawBody)
  } catch {
    return new Response(JSON.stringify({ error: 'bad payload' }), { status: 400, headers: corsHeaders })
  }

  try {
    const sb = getSupabaseAdmin()
    const d = event.data ?? {}
    const customer = d.customer ?? {}
    const subscription = d.subscription ?? {}
    const code: string | undefined = subscription.subscription_code ?? d.subscription_code
    const email: string | undefined = customer.email ?? d.email

    const patch: Record<string, unknown> = { status: 'active', updated_at: new Date().toISOString() }
    if (email) patch.provider_email = email
    if (code) patch.provider_subscription_code = code
    if (subscription.next_payment_date) patch.renews_at = subscription.next_payment_date

    if (event.event === 'subscription.disable') {
      patch.status = 'canceled'
      if (code) {
        await sb.from('subscriptions').update(patch).eq('provider_subscription_code', code)
      }
      return new Response('ok', { status: 200, headers: corsHeaders })
    }
    if (code) {
      const { data: row } = await sb.from('subscriptions').select('id,user_id').eq('provider_subscription_code', code).maybeSingle()
      if (row) {
        await sb.from('subscriptions').update(patch).eq('id', row.id)
        if (event.event === 'charge.success' && email) await notifyReceipt(email, d, subscription)
        return new Response('ok', { status: 200, headers: corsHeaders })
      }
    }

    if (email) {
      const { data: row } = await sb.from('subscriptions').select('id,user_id').eq('provider_email', email).maybeSingle()
      if (row) {
        await sb.from('subscriptions').update(patch).eq('id', row.id)
        if (event.event === 'charge.success') await notifyReceipt(email, d, subscription)
        return new Response('ok', { status: 200, headers: corsHeaders })
      }
      // Unknown payer with no prior row (webhook beat the subscribe call).
      const { data: profile } = await sb.from('candidate_profile').select('owner_id').eq('email', email).maybeSingle()
      if (profile) {
        await sb.from('subscriptions').upsert({
          user_id: profile.owner_id,
          provider_email: email,
          status: 'active',
          provider: 'paystack',
          plan: 'supporter-ghs5',
          ...(code ? { provider_subscription_code: code } : {}),
          started_at: d.paid_at ?? new Date().toISOString(),
          renews_at: subscription.next_payment_date ?? monthFrom(d.paid_at ?? null),
        }, { onConflict: 'user_id' })
        if (event.event === 'charge.success') await notifyReceipt(email, d, subscription)
      }
    }
    return new Response('ok', { status: 200, headers: corsHeaders })
  } catch (err) {
    console.error('paystack-webhook error', errMsg(err))
    return new Response(JSON.stringify({ error: errMsg(err) }), { status: 500, headers: corsHeaders })
  }
})
