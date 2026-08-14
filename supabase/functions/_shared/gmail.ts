// Gmail integration: OAuth token storage (AES-256-GCM encrypted at rest),
// access-token refresh, sending outreach from the user's own Gmail account,
// and reply detection so the tracker updates itself.

import { getSupabaseAdmin } from './supabase.ts'

const GOOGLE_AUTH_URL = 'https://oauth2.googleapis.com/token'
const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me'

function requireSecret(name: string): string {
  const v = Deno.env.get(name)
  if (!v) throw new Error(`${name} not set`)
  return v
}

export function googleClient(): { id: string; secret: string; redirectUri: string } {
  return {
    id: requireSecret('GOOGLE_CLIENT_ID'),
    secret: requireSecret('GOOGLE_CLIENT_SECRET'),
    redirectUri: requireSecret('GOOGLE_REDIRECT_URI'),
  }
}

export function appOrigin(): string {
  return Deno.env.get('APP_ORIGIN') ?? 'https://adwuma-wura.netlify.app'
}

// --- base64url ---------------------------------------------------------------

function b64urlFromBytes(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function bytesFromB64url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/')
  const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : ''
  const bin = atob(b64 + pad)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}

// --- token encryption (AES-256-GCM) ------------------------------------------

async function cryptoKey(): Promise<CryptoKey> {
  const secret = new TextEncoder().encode(requireSecret('GOOGLE_CRYPTO_SECRET'))
  const digest = await crypto.subtle.digest('SHA-256', secret)
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

export async function encryptToken(plaintext: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    await cryptoKey(),
    new TextEncoder().encode(plaintext),
  )
  const combined = new Uint8Array(iv.length + encrypted.byteLength)
  combined.set(iv)
  combined.set(new Uint8Array(encrypted), iv.length)
  return `v1:${b64urlFromBytes(combined)}`
}

export async function decryptToken(blob: string): Promise<string> {
  const parts = blob.split(':')
  if (parts[0] !== 'v1' || parts.length !== 2) throw new Error('Bad encrypted token format')
  const raw = bytesFromB64url(parts[1])
  const iv = raw.slice(0, 12)
  const data = raw.slice(12)
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await cryptoKey(), data)
  return new TextDecoder().decode(plaintext)
}

// --- state token (CSRF / callback auth for the OAuth dance) ------------------

export async function signState(payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(requireSecret('GOOGLE_CRYPTO_SECRET')),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload))
  return `${payload}.${Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('')}`
}

export async function verifyState(state: string): Promise<{ o: string; t: number } | null> {
  const dot = state.lastIndexOf('.')
  if (dot < 0) return null
  const payload = state.slice(0, dot)
  const expected = await signState(payload)
  if (expected.length !== state.length || expected !== state) return null
  try {
    const parsed = JSON.parse(atob(payload)) as { o?: unknown; t?: unknown }
    if (typeof parsed.o !== 'string' || typeof parsed.t !== 'number') return null
    if (Date.now() - parsed.t > 10 * 60 * 1000) return null
    return { o: parsed.o, t: parsed.t }
  } catch {
    return null
  }
}

// --- token lifecycle ----------------------------------------------------------

export type GmailTokens = {
  email: string
  accessToken: string
  refreshToken: string
  expiresAt: number
}

export async function getGmailTokens(ownerId: string): Promise<GmailTokens | null> {
  const sb = getSupabaseAdmin()
  const { data } = await sb
    .from('gmail_accounts')
    .select('*')
    .eq('owner_id', ownerId)
    .maybeSingle()
  if (!data) return null
  try {
    return {
      email: data.email,
      accessToken: await decryptToken(data.access_token_enc),
      refreshToken: await decryptToken(data.refresh_token_enc),
      expiresAt: new Date(data.token_expires_at).getTime(),
    }
  } catch {
    return null
  }
}

async function persistTokens(
  ownerId: string,
  email: string,
  accessToken: string,
  refreshToken: string,
  expiresIn: number,
): Promise<void> {
  const sb = getSupabaseAdmin()
  const accessEnc = await encryptToken(accessToken)
  const refreshEnc = await encryptToken(refreshToken)
  const expiresAt = new Date(Date.now() + Math.max(60, expiresIn) * 1000).toISOString()
  const row = {
    owner_id: ownerId,
    email,
    access_token_enc: accessEnc,
    refresh_token_enc: refreshEnc,
    token_expires_at: expiresAt,
    scopes: 'email gmail.send gmail.readonly',
  }
  const { error: delErr } = await sb.from('gmail_accounts').delete().eq('owner_id', ownerId)
  if (delErr) throw new Error(delErr.message)
  const { error: insErr } = await sb.from('gmail_accounts').insert(row)
  if (insErr) throw new Error(insErr.message)
}

export async function refreshAccessToken(refreshToken: string): Promise<{ access_token: string; expires_in: number }> {
  const { id, secret } = googleClient()
  const body = new URLSearchParams({
    client_id: id,
    client_secret: secret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  })
  const res = await fetch(GOOGLE_AUTH_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  })
  const json = (await res.json()) as { access_token?: string; expires_in?: number; error?: string }
  if (!res.ok || !json.access_token) throw new Error(json.error ?? `Token refresh failed: HTTP ${res.status}`)
  return { access_token: json.access_token, expires_in: json.expires_in ?? 3600 }
}

export async function ensureAccessToken(ownerId: string): Promise<GmailTokens> {
  const tokens = await getGmailTokens(ownerId)
  if (!tokens) throw new Error('No Gmail connection. Connect it in Settings first.')
  if (tokens.expiresAt - Date.now() > 60_000) return tokens
  const fresh = await refreshAccessToken(tokens.refreshToken)
  await persistTokens(ownerId, tokens.email, fresh.access_token, tokens.refreshToken, fresh.expires_in)
  return { ...tokens, accessToken: fresh.access_token, expiresAt: Date.now() + fresh.expires_in * 1000 }
}

export async function revokeTokens(ownerId: string): Promise<void> {
  const tokens = await getGmailTokens(ownerId)
  if (tokens) {
    try {
      const { id, secret } = googleClient()
      const body = new URLSearchParams({ token: tokens.refreshToken, client_id: id, client_secret: secret })
      await fetch(`https://oauth2.googleapis.com/revoke?${body.toString()}`, { method: 'POST' })
    } catch {
      // revocation is best-effort
    }
  }
  const sb = getSupabaseAdmin()
  await sb.from('gmail_accounts').delete().eq('owner_id', ownerId)
}

export async function storeOauthTokens(
  ownerId: string,
  accessToken: string,
  refreshToken: string,
  expiresIn: number,
  email: string,
): Promise<void> {
  await persistTokens(ownerId, email, accessToken, refreshToken, expiresIn)
}

// --- sending -----------------------------------------------------------------

function encodeRfc2047(text: string): string {
  if (/[^\x00-\x7F]/.test(text)) {
    const bytes = new TextEncoder().encode(text)
    let bin = ''
    for (const b of bytes) bin += String.fromCharCode(b)
    return `=?UTF-8?B?${btoa(bin)}?=`
  }
  return text
}

export function buildRawMessage(from: string, to: string, subject: string, body: string): string {
  const headers = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${encodeRfc2047(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@adwuma.local>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
  ]
  const bodyB64 = btoa(String.fromCharCode(...new TextEncoder().encode(body)))
  const lines = bodyB64.match(/.{1,76}/g) ?? [bodyB64]
  return headers.join('\r\n') + '\r\n' + lines.join('\r\n')
}

export function b64url(s: string): string {
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function gmailRequest(
  accessToken: string,
  path: string,
  init: RequestInit = {},
): Promise<{ status: number; json: unknown }> {
  const res = await fetch(`${GMAIL_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  })
  const json = await res.json().catch(() => ({}))
  return { status: res.status, json }
}

export type SentMessage = { id: string; threadId: string }

export async function sendGmailMessage(
  accessToken: string,
  to: string,
  subject: string,
  body: string,
  from: string,
): Promise<SentMessage> {
  const raw = buildRawMessage(from, to, subject, body)
  const { status, json } = await gmailRequest(accessToken, '/messages/send', {
    method: 'POST',
    body: JSON.stringify({ raw: b64url(raw) }),
  })
  if (status !== 200) {
    const m = (json as { error?: { message?: string } }).error?.message ?? `Gmail send failed: HTTP ${status}`
    throw new Error(m)
  }
  const r = json as { id?: string; threadId?: string }
  return { id: r.id ?? '', threadId: r.threadId ?? '' }
}

// --- reply detection ----------------------------------------------------------

export async function fetchThreadMessages(
  accessToken: string,
  threadId: string,
): Promise<Array<{ id: string; date: string; from: string; snippet: string }>> {
  const { status, json } = await gmailRequest(accessToken, `/threads/${threadId}?format=metadata`)
  if (status !== 200) throw new Error(`Could not load Gmail thread: HTTP ${status}`)
  const thread = json as {
    messages?: Array<{
      id?: string
      payload?: { headers?: Array<{ name?: string; value?: string }> }
      snippet?: string
      internalDate?: string
    }>
  }
  return (thread.messages ?? []).map((m) => {
    const headers = Object.fromEntries(
      (m.payload?.headers ?? []).filter((h) => h.name).map((h) => [h.name!.toLowerCase(), h.value ?? '']),
    )
    const from = (headers['from'] ?? '').match(/<([^<>]+)>/) ?? [headers['from']]
    return {
      id: m.id ?? '',
      date: new Date(Number(m.internalDate ?? Date.now())).toISOString(),
      from: (from[1] ?? from[0] ?? '').trim(),
      snippet: (m.snippet ?? '').slice(0, 240),
    }
  })
}

export function findReply(
  messages: Array<{ id: string; date: string; from: string; snippet: string }>,
  myEmail: string,
): { date: string; from: string; snippet: string } | null {
  const mine = myEmail.toLowerCase()
  const replies = messages
    .filter((m) => m.from.toLowerCase() !== mine && m.from !== '')
    .sort((a, b) => a.date.localeCompare(b.date))
  if (replies.length === 0) return null
  const last = replies[replies.length - 1]
  return { date: last.date, from: last.from, snippet: last.snippet }
}
