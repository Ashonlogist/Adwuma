// Gmail OAuth: starts the Google consent flow (returns the authorization URL),
// handles the callback (exchanges code -> tokens, stores them encrypted), and
// supports disconnecting. The callback comes back from Google with no auth
// header, so this function runs with verify_jwt=false and authenticates the
// start/disconnect actions from the JWT, and the callback via a signed state.

import { corsHeaders } from '../_shared/cors.ts'
import { getUserFromRequest } from '../_shared/auth.ts'
import {
  googleClient,
  appOrigin,
  signState,
  verifyState,
  storeOauthTokens,
  revokeTokens,
} from '../_shared/gmail.ts'

const SCOPES = 'email https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { ...corsHeaders, Location: location } })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  const url = new URL(req.url)

  // --- OAuth callback from Google ---
  const code = url.searchParams.get('code')
  const state = url.searchParams.get('state')
  const error = url.searchParams.get('error')
  if (error) {
    return redirect(`${appOrigin()}/settings?gmail=error`)
  }
  if (code) {
    const verified = await verifyState(state ?? '')
    if (!verified) {
      return redirect(`${appOrigin()}/settings?gmail=error`)
    }
    try {
      const { id, secret, redirectUri } = googleClient()
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: id,
          client_secret: secret,
          code,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }).toString(),
      })
      const token = (await tokenRes.json()) as {
        access_token?: string
        refresh_token?: string
        expires_in?: number
        id_token?: string
        error?: string
      }
      if (!tokenRes.ok || !token.access_token || !token.refresh_token) {
        throw new Error(token.error ?? `Token exchange failed: HTTP ${tokenRes.status}`)
      }
      const email = emailFromIdToken(token.id_token ?? '') ?? 'connected@gmail.com'
      await storeOauthTokens(verified.o, token.access_token, token.refresh_token, token.expires_in ?? 3600, email)
      return redirect(`${appOrigin()}/settings?gmail=connected`)
    } catch (err) {
      console.error('gmail-oauth callback failed', err instanceof Error ? err.message : err)
      return redirect(`${appOrigin()}/settings?gmail=error`)
    }
  }

  // --- Start / disconnect via the app (JWT required) ---
  const user = await getUserFromRequest(req)
  if (!user) return json({ error: 'Not signed in' }, 401)

  let body: { action?: string } = {}
  try {
    body = await req.json().catch(() => ({})) as { action?: string }
  } catch {
    // fall through
  }
  const action = url.searchParams.get('action') ?? body.action

  if (action === 'start') {
    const { id, redirectUri } = googleClient()
    const payload = btoa(JSON.stringify({ o: user.id, t: Date.now() }))
    const state = await signState(payload)
    const params = new URLSearchParams({
      client_id: id,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: SCOPES,
      access_type: 'offline',
      prompt: 'consent',
      state,
    })
    return json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` })
  }

  if (action === 'disconnect') {
    await revokeTokens(user.id)
    return json({ ok: true })
  }

  return json({ error: 'Unknown action' }, 400)
})

function emailFromIdToken(idToken: string): string | null {
  try {
    const payload = idToken.split('.')[1]
    if (!payload) return null
    const pad = payload.length % 4 ? '='.repeat(4 - (payload.length % 4)) : ''
    const parsed = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/') + pad)) as { email?: string }
    return parsed.email ?? null
  } catch {
    return null
  }
}
