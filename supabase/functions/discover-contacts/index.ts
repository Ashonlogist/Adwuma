import { politeFetch, robotsAllowed, sleep, errMsg } from '../_shared/ai.ts'
import { corsHeaders } from '../_shared/cors.ts'

// Contact discovery: politely crawl a company's official site for email,
// WhatsApp and social (LinkedIn/Facebook/Instagram) channels. Emails found
// directly on the site are "found"; addresses guessed from a name + common
// patterns are "inferred" and clearly flagged. An optional verification step
// upgrades inferred addresses to "verified".

const COMMON_PATHS = ['', '/careers', '/contact', '/contact-us', '/about', '/about-us', '/team', '/join', '/jobs', '/career']

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g
const MAILTO_RE = /mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi
const WAME_RE = /(?:wa\.me\/)(\d{8,15})/gi
const WAPI_RE = /(?:api\.whatsapp\.com\/send\?phone=)(\d{8,15})/gi
const PHONE_RE = /\+\d{8,15}/g
const LINKEDIN_RE = /https?:\/\/(?:www\.|ae\.)?linkedin\.com\/in\/[A-Za-z0-9._-]{1,80}/gi
const FACEBOOK_RE = /https?:\/\/(?:www\.|m\.)?facebook\.com\/[A-Za-z0-9.]{3,80}/gi
const INSTAGRAM_RE = /https?:\/\/(?:www\.)?instagram\.com\/[A-Za-z0-9._]{1,80}/gi

const SOCIAL_SKIP = [
  'linkedin.com/company',
  'linkedin.com/posts',
  'linkedin.com/share',
  'linkedin.com/feed',
  'facebook.com/share',
  'facebook.com/sharer',
  'facebook.com/login',
  'facebook.com/groups',
  'facebook.com/policy',
  'instagram.com/explore',
  'instagram.com/reel',
  'instagram.com/p/',
]

type RawContact = {
  email?: string
  whatsapp_number?: string
  linkedin_url?: string
  facebook_url?: string
  instagram_url?: string
  name?: string
  role_title?: string
  source_url?: string
}

function rolePriority(email: string): number {
  const local = email.split('@')[0].toLowerCase()
  if (/(careers|career|jobs|job|hiring|hr|recruitment|recruit|humanresources|talent)/.test(local)) return 0
  if (/(info|contact|hello|enquiries|inquiries|admin|office)/.test(local)) return 1
  return 2
}

function plausibleNameWord(w: string): boolean {
  return /^[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ-]+$/.test(w)
}

function domainOf(url: string): string | null {
  try {
    return new URL(url).hostname
  } catch {
    return null
  }
}

function looksSuspicious(email: string): boolean {
  return /(example|sentry|wixpress|@wix|@godaddy|@logo|@placeholder|@email\.com|@domain)/i.test(email)
}

function extractRawContacts(html: string, pageUrl: string): RawContact[] {
  const out: RawContact[] = []
  const domain = domainOf(pageUrl) ?? ''

  const mails = new Set<string>()
  for (const m of html.matchAll(MAILTO_RE)) mails.add(m[1].toLowerCase())
  for (const m of html.matchAll(EMAIL_RE)) {
    const e = m[0].toLowerCase()
    if (!looksSuspicious(e)) {
      if (!domain || e.endsWith(domain)) mails.add(e)
    }
  }

  for (const email of mails) {
    out.push({ email, source_url: pageUrl })
  }

  const was = new Set<string>()
  for (const m of html.matchAll(WAME_RE)) was.add(m[1])
  for (const m of html.matchAll(WAPI_RE)) was.add(m[1])
  // A +phone that appears near the word WhatsApp on the page.
  const lower = html.toLowerCase()
  if (lower.includes('whatsapp')) {
    for (const m of html.matchAll(PHONE_RE)) {
      const num = m[0].replace(/\D/g, '')
      if (num.length >= 8 && num.length <= 15) was.add(num)
    }
  }
  for (const num of was) {
    out.push({ whatsapp_number: `+${num}`, source_url: pageUrl })
  }

  // Social profile links. Attach to the first email contact on the page when
  // possible so "HR Manager" and "their LinkedIn" stay one contact.
  const social: Array<[keyof RawContact, RegExp]> = [
    ['linkedin_url', LINKEDIN_RE],
    ['facebook_url', FACEBOOK_RE],
    ['instagram_url', INSTAGRAM_RE],
  ]
  for (const [key, re] of social) {
    const seen = new Set<string>()
    for (const m of html.matchAll(re)) {
      const url = m[0].replace(/\/+$/, '')
      if (seen.has(url) || SOCIAL_SKIP.some((s) => url.toLowerCase().includes(s))) continue
      seen.add(url)
      const target = out.find((c) => c.email && !c[key])
      if (target) {
        target[key] = url
      } else {
        out.push({ [key]: url, source_url: pageUrl })
      }
    }
  }

  // Person + role heuristics: "HR Manager", "Recruitment", "Store Manager" near a capitalised name.
  const roleRe = /(?:HR|Human Resources|Recruitment|Recruiting|Talent|Hiring|Careers|Store|Operations|Office|Workshop)\s*(?:Manager|Lead|Director|Specialist|Coordinator)/gi
  for (const m of html.matchAll(roleRe)) {
    const idx = m.index ?? 0
    const window = html.slice(Math.max(0, idx - 200), idx + 400)
    const words = window.split(/[\s<>&,;()]+/)
    const named = words.filter(plausibleNameWord)
    const bestName = named[0]
    if (bestName && bestName.toLowerCase() !== m[0].toLowerCase().split(' ')[0].toLowerCase()) {
      const existing = out.find((c) => c.email && !c.role_title)
      const role = m[0]
      if (existing) {
        existing.name = bestName
        existing.role_title = role
      } else {
        out.push({ name: bestName, role_title: role, source_url: pageUrl })
      }
    }
  }

  return out
}

async function verifyEmail(email: string): Promise<boolean> {
  const mode = Deno.env.get('EMAIL_VERIFY_PROVIDER')
  if (mode === 'neverthrow') {
    // Pluggable verification endpoint. Adopt any provider later without
    // restructuring the function — swap this block or add a provider branch.
    const key = Deno.env.get('EMAIL_VERIFY_API_KEY')
    if (!key) return false
    try {
      const res = await fetch('https://api.neverbounce.com/v4/single/check', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key, email, address: email }),
      })
      if (!res.ok) return false
      const data = await res.json()
      return data.result === 'valid' || data.status === 'valid'
    } catch {
      return false
    }
  }
  // No verifier configured → nothing gets "verified", inferred stays flagged.
  return false
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const { company } = await req.json()
    const website = company?.website
    if (!website) {
      return new Response(JSON.stringify({ error: 'company.website required' }), { status: 400, headers: corsHeaders })
    }

    const root = new URL(website).origin
    const found: RawContact[] = []
    const visited: string[] = []

    for (const path of COMMON_PATHS) {
      const url = new URL(path, root)
      if (visited.includes(url.pathname)) continue
      visited.push(url.pathname)
      if (!(await robotsAllowed(url))) continue
      const html = await politeFetch(url.toString())
      if (html) {
        found.push(...extractRawContacts(html, url.toString()))
      }
      await sleep(400) // polite pacing
      if (found.filter((c) => c.email || c.whatsapp_number || c.linkedin_url || c.facebook_url || c.instagram_url).length >= 8) break
    }

    // Deduplicate.
    const seenEmails = new Set<string>()
    const seenWas = new Set<string>()
    const seenLinkedin = new Set<string>()
    const seenFacebook = new Set<string>()
    const seenInstagram = new Set<string>()
    const contacts: Array<{
      email?: string | null
      whatsapp_number?: string | null
      linkedin_url?: string | null
      facebook_url?: string | null
      instagram_url?: string | null
      name?: string | null
      role_title?: string | null
      confidence: 'verified' | 'found' | 'inferred'
      source_url?: string | null
      notes?: string | null
    }> = []

    for (const c of found) {
      if (c.email && !seenEmails.has(c.email)) {
        seenEmails.add(c.email)
        contacts.push({
          email: c.email,
          linkedin_url: c.linkedin_url ?? null,
          facebook_url: c.facebook_url ?? null,
          instagram_url: c.instagram_url ?? null,
          name: c.name ?? null,
          role_title: c.role_title ?? null,
          confidence: 'found',
          source_url: c.source_url ?? null,
          notes: 'Address found on the company website.',
        })
      } else if (c.whatsapp_number && !seenWas.has(c.whatsapp_number)) {
        seenWas.add(c.whatsapp_number)
        contacts.push({
          whatsapp_number: c.whatsapp_number,
          linkedin_url: c.linkedin_url ?? null,
          facebook_url: c.facebook_url ?? null,
          instagram_url: c.instagram_url ?? null,
          name: c.name ?? null,
          role_title: c.role_title ?? null,
          confidence: 'found',
          source_url: c.source_url ?? null,
          notes: 'WhatsApp number listed on the company website.',
        })
      } else if (c.linkedin_url && !seenLinkedin.has(c.linkedin_url)) {
        seenLinkedin.add(c.linkedin_url)
        contacts.push({
          linkedin_url: c.linkedin_url,
          name: c.name ?? null,
          role_title: c.role_title ?? null,
          confidence: 'found',
          source_url: c.source_url ?? null,
          notes: 'LinkedIn profile linked on the company website.',
        })
      } else if (c.facebook_url && !seenFacebook.has(c.facebook_url)) {
        seenFacebook.add(c.facebook_url)
        contacts.push({
          facebook_url: c.facebook_url,
          name: c.name ?? null,
          role_title: c.role_title ?? null,
          confidence: 'found',
          source_url: c.source_url ?? null,
          notes: 'Facebook page linked on the company website.',
        })
      } else if (c.instagram_url && !seenInstagram.has(c.instagram_url)) {
        seenInstagram.add(c.instagram_url)
        contacts.push({
          instagram_url: c.instagram_url,
          name: c.name ?? null,
          role_title: c.role_title ?? null,
          confidence: 'found',
          source_url: c.source_url ?? null,
          notes: 'Instagram page linked on the company website.',
        })
      }
    }

    // Sort role-relevant emails first.
    contacts.sort((a, b) => {
      const pa = a.email ? rolePriority(a.email) : 2
      const pb = b.email ? rolePriority(b.email) : 2
      return pa - pb
    })

    // Inference: a named person without an email on a corporate domain.
    const domain = root.replace(/^https?:\/\//, '').replace(/^www\./, '')
    for (const c of contacts) {
      if (c.name && !c.email) {
        const first = c.name.split(' ')[0].toLowerCase()
        const last = c.name.split(' ').slice(1).join('').toLowerCase()
        if (first && last) {
          const inferred = `${first}.${last}@${domain}`
          if (await verifyEmail(inferred)) {
            contacts.push({ email: inferred, name: c.name, role_title: c.role_title, confidence: 'verified', source_url: c.source_url, notes: 'Inferred from name + domain, then verified via mailbox check.' })
          } else {
            contacts.push({ email: inferred, name: c.name, role_title: c.role_title, confidence: 'inferred', source_url: c.source_url, notes: 'Inferred from name + common email pattern. NOT confirmed — verify before use.' })
          }
        }
      }
    }

    return new Response(JSON.stringify(contacts), {
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: errMsg(err) }), { status: 500, headers: corsHeaders })
  }
})
