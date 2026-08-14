// Shared company → website resolution. Search tiers are keyless and free;
// Gemini (via callClaude) is an optional last resort used by the interactive
// resolver but skipped by batch runs so a big backfill never burns AI quota.

import { callClaude, sleep } from './ai.ts'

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

/** Free, keyless search tier. Instant Answer JSON is sparse but never captcha'd. */
async function searchViaDuckDuckGo(name: string): Promise<string | null> {
  try {
    const q = encodeURIComponent(`${name} official website`)
    const res = await fetch(`https://api.duckduckgo.com/?q=${q}&format=json&no_html=1&no_redirect=1`, {
      headers: { 'user-agent': 'AdwumaJobAssistant/1.0 (company resolution)' },
    })
    if (!res.ok) return null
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
    return pickBestOrigin(urls)
  } catch {
    return null
  }
}

/**
 * Wikidata's "official website" property (P856) is human-curated and keyless —
 * a reliable middle tier between a search engine and the AI fallback.
 */
async function searchViaWikidata(name: string): Promise<string | null> {
  try {
    const searchRes = await fetch(
      `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(name)}&language=en&limit=5&format=json`,
      { headers: { 'user-agent': 'AdwumaJobAssistant/1.0 (company resolution)', accept: 'application/json' } },
    )
    if (!searchRes.ok) return null
    const searchData = await searchRes.json()
    const ids: string[] = (searchData.search ?? []).slice(0, 5).map((r: { id: string }) => r.id)
    if (!ids.length) return null
    await sleep(400) // polite pacing — Wikidata throttles rapid requests
    const entityRes = await fetch(
      `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids.join('|')}&props=claims&format=json`,
      { headers: { 'user-agent': 'AdwumaJobAssistant/1.0 (company resolution)', accept: 'application/json' } },
    )
    if (!entityRes.ok) return null
    const entityData = await entityRes.json()
    for (const id of ids) {
      for (const claim of entityData.entities?.[id]?.claims?.P856 ?? []) {
        const value = claim.mainsnak?.datavalue?.value
        if (typeof value === 'string') {
          try {
            return new URL(value).origin
          } catch {
            // malformed value — keep looking
          }
        }
      }
    }
  } catch {
    // ignore — next tier takes over
  }
  return null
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
    // Any real response counts — parked/missing domains don't serve content,
    // and some live sites return 403/503 to bots while remaining real.
    return res.status !== 404 && res.status !== 410
  } catch {
    return false
  }
}

/**
 * Last resort: the LLM's training knowledge covers most companies. The result
 * is sanity-checked against the live domain to catch hallucinations. Skips
 * when `useAi` is false (batch mode) to protect shared free-tier quota.
 */
async function resolveViaAi(name: string, country?: string | null): Promise<string | null> {
  try {
    const text = await callClaude({
      system:
        'You resolve a company name to its official website. Return JSON only: {"website": "https://..."} or {"website": null} if you are not confident. Never return job boards, news articles or social profiles.',
      prompt: `Company name: ${name}\nCountry: ${country ?? 'unknown'}`,
      json: true,
      maxTokens: 200,
    })
    const parsed = JSON.parse(text) as { website?: string | null }
    const website = parsed.website
    if (!website) return null
    let origin: string
    try {
      origin = new URL(website).origin
    } catch {
      return null
    }
    return (await verifyDomain(origin)) ? origin : null
  } catch {
    return null
  }
}

export async function resolveCompanyWebsite(
  name: string,
  country?: string | null,
  opts: { useAi?: boolean } = {},
): Promise<string | null> {
  const useAi = opts.useAi !== false

  let website = await searchViaDuckDuckGo(name)
  if (!website) website = await searchViaWikidata(name)
  if (!website && useAi) website = await resolveViaAi(name, country)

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
  return website
}
