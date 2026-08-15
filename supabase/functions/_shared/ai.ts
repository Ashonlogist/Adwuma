// Shared helpers for Edge Functions: Claude calls with strict JSON output,
// plus polite fetching utilities for contact discovery.

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages'
const GEMINI_URL =
  'https://generativelanguage.googleapis.com/v1beta/models'
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'

export type ClaudeResult = {
  text: string
  model: string
}

/**
 * Ask an LLM for text. Provider order:
 *   1. Anthropic (CLAUDE_MODEL) if ANTHROPIC_API_KEY is set
 *   2. OpenRouter (OPENROUTER_MODEL) if OPENROUTER_API_KEY is set
 *   3. Google Gemini free tier if GEMINI_API_KEY is set
 * If the first provider errors (rate limits, outages, bad responses) we fall
 * through to the next configured provider, so a single exhausted free-tier
 * quota never breaks drafting or batch scoring. Throws only when all
 * configured providers fail.
 */
export async function callClaude(opts: {
  system: string
  prompt: string
  json?: boolean
  maxTokens?: number
}): Promise<string> {
  const providers: Array<{ name: string; key: string; fn: typeof callAnthropic }> = []
  const anthropicKey = Deno.env.get('ANTHROPIC_API_KEY')
  const openRouterKey = Deno.env.get('OPENROUTER_API_KEY')
  const geminiKey = Deno.env.get('GEMINI_API_KEY')
  if (anthropicKey) providers.push({ name: 'Anthropic', key: anthropicKey, fn: callAnthropic })
  if (openRouterKey) providers.push({ name: 'OpenRouter', key: openRouterKey, fn: callOpenRouter })
  if (geminiKey) providers.push({ name: 'Gemini', key: geminiKey, fn: callGemini })
  if (providers.length === 0) {
    throw new Error('No AI provider configured (set ANTHROPIC_API_KEY, OPENROUTER_API_KEY or GEMINI_API_KEY)')
  }
  let lastErr: unknown
  for (const p of providers) {
    try {
      return await p.fn(opts, p.key)
    } catch (err) {
      lastErr = err
      console.warn(`[adwuma-ai] ${p.name} failed (${errMsg(err).slice(0, 140)}), trying next provider`)
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('All AI providers failed')
}

async function callAnthropic(opts: {
  system: string
  prompt: string
  json?: boolean
  maxTokens?: number
}, key: string): Promise<string> {
  const model = Deno.env.get('CLAUDE_MODEL') ?? 'claude-sonnet-4-5'
  const text = await retryOnQuota(async () => {
    const res = await fetch(ANTHROPIC_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: opts.maxTokens ?? 2048,
        system: opts.system,
        messages: [{ role: 'user', content: opts.prompt }],
      }),
    })
    if (!res.ok) {
      const body = await res.text()
      throw new Error(`Anthropic ${res.status}: ${body.slice(0, 300)}`)
    }
    const data = await res.json()
    return data.content
      ?.filter((b: { type: string }) => b.type === 'text')
      .map((b: { text: string }) => b.text)
      .join('\n')
  })
  if (opts.json) return stripJson(text ?? '')
  return text ?? ''
}

async function callOpenRouter(opts: {
  system: string
  prompt: string
  json?: boolean
  maxTokens?: number
}, key: string): Promise<string> {
  const model = Deno.env.get('OPENROUTER_MODEL') ?? 'poolside/laguna-s-2.1:free'
  const text = await retryOnQuota(async () => {
    const res = await fetch(OPENROUTER_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        max_tokens: opts.maxTokens ?? 2048,
        messages: [
          { role: 'system', content: opts.system },
          { role: 'user', content: opts.prompt },
        ],
        // OpenRouter maps this onto the provider's native json mode; our
        // system prompts already mention JSON, which satisfies the gate.
        ...(opts.json ? { response_format: { type: 'json_object' } } : {}),
      }),
    })
    if (!res.ok) {
      const body = await res.text()
      throw new Error(`OpenRouter ${res.status}: ${body.slice(0, 300)}`)
    }
    const data = await res.json()
    return data.choices?.[0]?.message?.content ?? ''
  })
  if (opts.json) return stripJson(text ?? '')
  return text ?? ''
}

async function callGemini(opts: {
  system: string
  prompt: string
  json?: boolean
  maxTokens?: number
}, key: string): Promise<string> {
  const model = Deno.env.get('GEMINI_MODEL') ?? 'gemini-2.5-flash'
  const text = await retryOnQuota(async () => {
    const res = await fetch(
      `${GEMINI_URL}/${model}:generateContent?key=${key}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: opts.system }] },
          contents: [{ role: 'user', parts: [{ text: opts.prompt }] }],
          generationConfig: {
            maxOutputTokens: opts.maxTokens ?? 2048,
            ...(opts.json ? { responseMimeType: 'application/json' } : {}),
          },
        }),
      },
    )
    if (!res.ok) {
      const body = await res.text()
      throw new Error(`Gemini ${res.status}: ${body.slice(0, 300)}`)
    }
    const data = await res.json()
    return data.candidates?.[0]?.content?.parts
      ?.map((p: { text?: string }) => p.text ?? '')
      .join('\n')
  })
  if (opts.json) return stripJson(text ?? '')
  return text ?? ''
}

/**
 * Free tiers throttle with HTTP 429. Instead of failing a whole batch run, wait
 * with exponential backoff and retry a few times so a run can ride out a burst.
 * A DAILY cap (e.g. OpenRouter "free-models-per-day") won't clear in seconds,
 * so those are not retried — the caller falls through to the next provider.
 */
async function retryOnQuota<T>(fn: () => Promise<T>): Promise<T> {
  const delays = [2_000, 4_000, 8_000, 15_000]
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn()
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (/free-models-per-day|daily.*limit|limit.*daily/i.test(msg)) throw err
      if (attempt >= delays.length || !/429|quota|rate.?limit|Resource has been exhausted/i.test(msg)) {
        throw err
      }
      console.warn(`AI quota hit, retrying in ${delays[attempt]}ms: ${msg.slice(0, 120)}`)
      await sleep(delays[attempt])
    }
  }
}

/**
 * The spec asks for "only valid JSON, no preamble or markdown fences". We still
 * strip defensively on the function side so a stray thought never breaks a job.
 */
export function stripJson(text: string): string {
  const trimmed = text.trim()
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (fenced) return fenced[1].trim()
  const start = trimmed.indexOf('[')
  const objStart = trimmed.indexOf('{')
  const first = start === -1 ? objStart : objStart === -1 ? start : Math.min(start, objStart)
  if (first === -1) return trimmed
  const lastBracket = trimmed.lastIndexOf(']')
  const lastBrace = trimmed.lastIndexOf('}')
  const last = Math.max(lastBracket, lastBrace)
  if (last === -1) return trimmed.slice(first)
  return trimmed.slice(first, last + 1)
}

export function parseJson<T>(text: string): T {
  const cleaned = stripJson(text)
  // The model can truncate a long JSON array at the output-token limit. Try
  // progressively harder repairs so one clipped array never breaks a run.
  const attempts: string[] = [cleaned, `${cleaned}]`]
  const lastBrace = cleaned.lastIndexOf('}')
  if (lastBrace > 1) {
    attempts.push(cleaned.slice(0, lastBrace + 1))
    attempts.push(`${cleaned.slice(0, lastBrace + 1)}]`)
  }
  const lastBracket = cleaned.lastIndexOf(']')
  if (lastBracket > 1) attempts.push(cleaned.slice(0, lastBracket + 1))
  for (const candidate of attempts) {
    try {
      return JSON.parse(candidate) as T
    } catch {
      // try the next candidate
    }
  }
  throw new Error('Model did not return parseable JSON')
}

/**
 * Like parseJson but for ARRAY-returning prompts. Many providers run JSON-mode
 * as "must be a JSON object", so models wrap the array — {"results":[...]} or
 * {"jobs":[...]} — which used to crash ".filter is not a function". Unwrap
 * those known shapes, and tolerate truncation like parseJson does.
 */
export function parseJsonArray<T>(text: string): T[] {
  const cleaned = stripJson(text)
  const candidates: string[] = [cleaned, `${cleaned}]`]
  const lastBrace = cleaned.lastIndexOf('}')
  if (lastBrace > 1) {
    candidates.push(cleaned.slice(0, lastBrace + 1))
    candidates.push(`${cleaned.slice(0, lastBrace + 1)}]`)
  }
  const lastBracket = cleaned.lastIndexOf(']')
  if (lastBracket > 1) candidates.push(cleaned.slice(0, lastBracket + 1))
  const lastErr: unknown[] = []
  for (const candidate of candidates) {
    try {
      const v = JSON.parse(candidate) as unknown
      if (Array.isArray(v)) return v as T[]
      if (v && typeof v === 'object') {
        const obj = v as Record<string, unknown>
        for (const key of ['results', 'jobs', 'data', 'items', 'outreach']) {
          const maybe = obj[key]
          if (Array.isArray(maybe)) return maybe as T[]
        }
      }
    } catch (e) {
      lastErr.push(e)
    }
  }
  throw new Error(`Model did not return parseable JSON array (${lastErr.length} attempts)`)
}

// ---------------------------------------------------------------------------
// Polite fetching (contact discovery)
// ---------------------------------------------------------------------------

export const USER_AGENT =
  'AdwumaJobAssistant/1.0 (+https://adwuma.local; personal job-search outreach tool)'

export async function politeFetch(url: string): Promise<string | null> {
  const body = await fetchText(url)
  return body
}

async function fetchText(url: string): Promise<string | null> {
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 12_000)
    const res = await fetch(url, {
      headers: {
        'user-agent': USER_AGENT,
        accept: 'text/html,application/xhtml+xml',
      },
      redirect: 'follow',
      signal: ctrl.signal,
    })
    clearTimeout(timer)
    if (!res.ok) return null
    const ct = res.headers.get('content-type') ?? ''
    if (!ct.includes('html')) return null
    return await res.text()
  } catch {
    return null
  }
}

/** Returns whether robots.txt disallows crawling the given path. */
export async function robotsAllowed(url: URL): Promise<boolean> {
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 6000)
    const res = await fetch(`${url.origin}/robots.txt`, {
      headers: { 'user-agent': USER_AGENT },
      signal: ctrl.signal,
    })
    clearTimeout(timer)
    if (!res.ok) return true // no robots.txt → assume allowed
    const text = await res.text()
    const rules = text
      .split('\n')
      .filter((l) => l.trim().toLowerCase().startsWith('disallow:'))
      .map((l) => l.split(':').slice(1).join(':').trim())
      .filter(Boolean)
    const path = url.pathname
    return !rules.some((r) => r !== '*' && path.startsWith(r))
  } catch {
    return true
  }
}

export async function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms))
}

/** Safe message extraction from an unknown caught value. */
export function errMsg(e: unknown): string {
  if (e instanceof Error) return e.message
  if (typeof e === 'string') return e
  try {
    return JSON.stringify(e)
  } catch {
    return String(e)
  }
}
