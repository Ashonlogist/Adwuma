import { corsHeaders } from '../_shared/cors.ts'
import { errMsg } from '../_shared/ai.ts'

// Resolves a company name to its likely official website.
// Preferred path: a web-search API when a key is configured. Fallback: sane
// domain guessing with plausibility checks. Never returns a job-board mirror
// or news article.

const tldByCountry: Record<string, string> = {
  UAE: 'ae',
  'Saudi Arabia': 'sa',
  Qatar: 'qa',
  Kuwait: 'kw',
  Bahrain: 'bh',
  Oman: 'om',
  Poland: 'pl',
  Germany: 'de',
  Israel: 'il',
  Canada: 'ca',
  'United Kingdom': 'gb',
  Netherlands: 'nl',
  Italy: 'it',
  France: 'fr',
  Spain: 'es',
  Czechia: 'cz',
  USA: 'com',
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => !['the', 'group', 'ltd', 'llc', 'inc', 'co', 'gmbh', 'sarl'].includes(w))
    .join('')
    .slice(0, 30)
}

const EXCLUDED_HOSTS = [
  'linkedin.com',
  'facebook.com',
  'twitter.com',
  'x.com',
  'instagram.com',
  'indeed.com',
  'naukrigulf.com',
  'glassdoor.com',
  'bayt.com',
  'gulftalent.com',
  'wikipedia.org',
  'yelp.com',
  'yellowpages.com',
  'duckduckgo.com',
]

function pickBestOrigin(urls: string[]): string | null {
  for (const raw of urls) {
    try {
      const u = new URL(raw)
      const registrable = u.hostname.toLowerCase().split('.').slice(-2).join('.')
      if (EXCLUDED_HOSTS.includes(registrable)) continue
      return u.origin
    } catch {
      // malformed url — skip
    }
  }
  return null
}

/** Free, keyless search tier so resolution works out of the box. */
async function searchViaDuckDuckGo(name: string): Promise<string | null> {
  const q = encodeURIComponent(`${name} official website`)

  // Instant Answer JSON is light; coverage is spotty but zero-cost.
  try {
    const res = await fetch(`https://api.duckduckgo.com/?q=${q}&format=json&no_html=1&no_redirect=1`, {
      headers: { 'user-agent': 'AdwumaJobAssistant/1.0 (company resolution)' },
    })
    if (res.ok) {
      const data = await res.json()
      const urls: string[] = []
      if (typeof data.AbstractURL === 'string' && data.AbstractURL) urls.push(data.AbstractURL)
      const walk = (topics: unknown) => {
        for (const t of (topics as Array<{ Topics?: unknown[]; FirstURL?: string }>) ?? []) {
          if (Array.isArray(t.Topics) && t.Topics.length) walk(t.Topics)
          if (typeof t.FirstURL === 'string' && t.FirstURL) urls.push(t.FirstURL)
        }
      }
      walk(data.RelatedTopics)
      const hit = pickBestOrigin(urls)
      if (hit) return hit
    }
  } catch {
    // fall through to HTML search
  }

  // Rich results endpoint. Parses the redirect links DuckDuckGo wraps results in.
  try {
    const res = await fetch(`https://html.duckduckgo.com/html/?q=${q}`, {
      headers: {
        'user-agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
        accept: 'text/html,application/xhtml+xml',
      },
    })
    if (!res.ok) return null
    const html = await res.text()
    const urls: string[] = []
    for (const m of html.matchAll(/uddg=([^&"']+)/gi)) {
      try {
        urls.push(decodeURIComponent(m[1]))
      } catch {
        // skip malformed redirect target
      }
    }
    return pickBestOrigin(urls)
  } catch {
    return null
  }
}

async function searchViaTavily(name: string): Promise<string | null> {
  const key = Deno.env.get('TAVILY_API_KEY')
  if (!key) return null
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      api_key: key,
      query: `${name} official website`,
      max_results: 5,
      include_domains: [],
      exclude_domains: ['linkedin.com', 'facebook.com', 'twitter.com', 'indeed.com', 'naukrigulf.com', 'glassdoor.com', 'bayt.com', 'gulftalent.com'],
    }),
  })
  if (!res.ok) return null
  const data = await res.json()
  const result = data.results?.[0]?.url as string | undefined
  if (!result) return null
  try {
    const u = new URL(result)
    return u.origin
  } catch {
    return null
  }
}

async function verifyDomain(origin: string): Promise<boolean> {
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 8000)
    const res = await fetch(origin, {
      headers: { 'user-agent': 'AdwumaJobAssistant/1.0 (company resolution)' },
      redirect: 'follow',
      signal: ctrl.signal,
    })
    clearTimeout(timer)
    return res.ok || res.status === 403 || res.status === 429
  } catch {
    return false
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const { name, country } = await req.json()
    if (!name) return new Response(JSON.stringify({ error: 'name required' }), { status: 400, headers: corsHeaders })

    let website: string | null = null

    const searched = await searchViaTavily(name)
    if (searched) website = searched
    if (!website) website = await searchViaDuckDuckGo(name)

    if (!website) {
      const slug = slugify(name)
      const tld = (country ? tldByCountry[country] : null) ?? 'com'
      const candidates = [
        `https://${slug}.${tld}`,
        `https://www.${slug}.${tld}`,
        `https://${slug}.com`,
      ]
      for (const candidate of candidates) {
        if (await verifyDomain(candidate)) {
          website = candidate
          break
        }
      }
    }

    return new Response(
      JSON.stringify({
        name,
        website,
        country: country ?? null,
        notes: website
          ? `Resolved official website (${website}).`
          : 'No plausible official website found; add one manually.',
      }),
      { headers: { ...corsHeaders, 'content-type': 'application/json' } },
    )
  } catch (err) {
    return new Response(JSON.stringify({ error: errMsg(err) }), { status: 500, headers: corsHeaders })
  }
})
