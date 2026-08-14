// Scheduled ingestion from public RSS/XML feeds a user configures in settings
// (e.g. company career feeds). Lightweight regex parsing — no heavy XML deps.

import { getSupabaseAdmin } from '../_shared/supabase.ts'
import { scorePendingJobsSafe } from '../_shared/ranking.ts'
import { isScheduledRequest } from '../_shared/guard.ts'
import { getUserFromRequest } from '../_shared/auth.ts'
import { corsHeaders } from '../_shared/cors.ts'
import { errMsg } from '../_shared/ai.ts'

function unescape(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
}

function parseFeed(xml: string): { items: Array<{ title: string; link: string; description: string; pubDate: string }>; feedTitle: string } {
  const feedTitle =
    unescape(xml.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i)?.[1] ?? '').trim().slice(0, 200)
  const items: Array<{ title: string; link: string; description: string; pubDate: string }> = []
  const itemRe = /<(?:item|entry)[\s\S]*?<\/(?:item|entry)>/gi
  for (const m of xml.matchAll(itemRe)) {
    const block = m[0]
    const tag = (name: string) => {
      const raw = block.match(new RegExp(`<${name}(?:[^>]*)>(?:<!\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?<\\/${name}>`, 'i'))?.[1] ?? ''
      return unescape(raw).trim()
    }
    const linkAttr = block.match(/<link(?:[^>]*?href="([^"]+)")?/i)?.[1]
    const link = tag('link') || linkAttr || ''
    if (!link || !tag('title')) continue
    items.push({
      title: tag('title').slice(0, 300),
      link,
      description: tag('description') || tag('summary') || '',
      pubDate: tag('pubDate') || tag('updated') || '',
    })
  }
  return { items, feedTitle }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  // Scheduled cron OR an authenticated user clicking "Fetch now" in settings.
  const user = await getUserFromRequest(req)
  if (!user && !isScheduledRequest(req)) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: corsHeaders })
  }
  try {
    const sb = getSupabaseAdmin()
    let query = sb.from('app_config').select('*')
    if (user) query = query.eq('owner_id', user.id)
    const { data: configs } = await query
    if (!configs) return new Response(JSON.stringify({ ingested: 0 }), { headers: corsHeaders })

    let totalIngested = 0

    for (const config of configs) {
      const sources = (config.sources ?? []) as Array<{ type: string; enabled?: boolean; config?: { feeds?: Array<{ label?: string; url?: string }> } }>
      const feeds = sources.filter((s) => s.type === 'rss' && s.enabled).flatMap((s) => s.config?.feeds ?? [])
      for (const feed of feeds) {
        if (!feed.url) continue
        try {
          const res = await fetch(feed.url, { headers: { 'user-agent': 'AdwumaJobAssistant/1.0' } })
          if (!res.ok) continue
          const xml = await res.text()
          const { items, feedTitle } = parseFeed(xml)
          const companyHint = feed.label ?? (feedTitle || 'Company')
          for (const item of items.slice(0, 30)) {
            const now = new Date().toISOString()
            const { error } = await sb.from('jobs').upsert(
              {
                owner_id: config.owner_id,
                title: item.title,
                company_name: companyHint.slice(0, 200),
                location: null,
                country: null,
                description: item.description?.slice(0, 10000) || null,
                salary_min: null,
                salary_max: null,
                salary_currency: null,
                source: 'rss',
                source_url: item.link,
                posted_date: item.pubDate ? new Date(item.pubDate).toISOString().slice(0, 10) : null,
                raw_payload: {},
                relevance_status: 'pending',
                status: 'active',
                created_at: now,
                updated_at: now,
              },
              { onConflict: 'owner_id,source_url' },
            )
            if (!error) totalIngested += 1
          }
        } catch (err) {
          console.error(`RSS ingest failed for ${feed.url}`, errMsg(err))
        }
      }
      await scorePendingJobsSafe(config.owner_id)
    }

    return new Response(JSON.stringify({ ingested: totalIngested }), {
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: errMsg(err) }), { status: 500, headers: corsHeaders })
  }
})
