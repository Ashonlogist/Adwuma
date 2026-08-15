// Scheduled background contact discovery. The feed can then surface "only
// jobs whose company has a reachable email/WhatsApp" without the user running
// discovery manually. Processes a small slice per owner per run (polite
// crawling), retries companies that failed on previous runs (contacts_discovered_at
// set even when nothing was found), and upserts channels into the contacts table.

import { getSupabaseAdmin } from '../_shared/supabase.ts'
import { discoverContacts, type DiscoveredContact } from '../_shared/contact-discovery.ts'
import { isScheduledRequest } from '../_shared/guard.ts'
import { corsHeaders } from '../_shared/cors.ts'
import { errMsg } from '../_shared/ai.ts'

const MAX_PER_OWNER = 4
const RETRY_AFTER_DAYS = 7

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (!isScheduledRequest(req)) {
    return new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: corsHeaders })
  }
  try {
    const sb = getSupabaseAdmin()
    const cutoff = new Date(Date.now() - RETRY_AFTER_DAYS * 24 * 60 * 60 * 1000).toISOString()

    const { data: companies } = await sb
      .from('companies')
      .select('id, owner_id, name, website')
      .not('website', 'is', null)
      .or(`contacts_discovered_at.is.null,contacts_discovered_at.lt.${cutoff}`)
      .order('updated_at', { ascending: true })
      .limit(500)

    // Group by owner and cap per owner so one huge backlog can't starve others.
    const byOwner = new Map<string, NonNullable<typeof companies>>()
    for (const c of companies ?? []) {
      const list = byOwner.get(c.owner_id) ?? []
      if (list.length < MAX_PER_OWNER) {
        list.push(c)
        byOwner.set(c.owner_id, list)
      }
    }

    let discovered = 0
    let stored = 0
    const results: Array<{ companyId: string; found: number }> = []

    for (const [ownerId, list] of byOwner) {
      for (const company of list) {
        try {
          const contacts = await discoverContacts(company)
          for (const c of contacts) {
            const row = toRow(c, ownerId, company.id)
            if (!row.email && !row.whatsapp_number) continue
            const { error } = await sb.from('contacts').upsert(row, {
              onConflict: 'owner_id,company_id,email',
              ignoreDuplicates: false,
            })
            if (error) {
              // WhatsApp-only contacts share the same unique path; fall back to
              // matching on the number when email is absent.
              if (row.email) throw error
              await sb.from('contacts').upsert(row, { onConflict: 'owner_id,company_id,whatsapp_number' })
            }
            stored += 1
          }
          await sb
            .from('companies')
            .update({ contacts_discovered_at: new Date().toISOString(), updated_at: new Date().toISOString() })
            .eq('id', company.id)
          discovered += 1
          results.push({ companyId: company.id, found: contacts.length })
        } catch (err) {
          console.error(`discover-contacts-bg: ${company.name}`, errMsg(err))
          // Mark attempted so we don't hammer a site that keeps failing; retry
          // kicks back in after RETRY_AFTER_DAYS.
          await sb
            .from('companies')
            .update({ contacts_discovered_at: new Date().toISOString() })
            .eq('id', company.id)
          discovered += 1
        }
      }
    }

    return new Response(
      JSON.stringify({ owners: byOwner.size, discovered, stored, companies: results }),
      { headers: { ...corsHeaders, 'content-type': 'application/json' } },
    )
  } catch (err) {
    return new Response(JSON.stringify({ error: errMsg(err) }), { status: 500, headers: corsHeaders })
  }
})

function toRow(c: DiscoveredContact, ownerId: string, companyId: string) {
  return {
    owner_id: ownerId,
    company_id: companyId,
    email: c.email ?? null,
    whatsapp_number: c.whatsapp_number ?? null,
    linkedin_url: c.linkedin_url ?? null,
    facebook_url: c.facebook_url ?? null,
    instagram_url: c.instagram_url ?? null,
    name: c.name ?? null,
    role_title: c.role_title ?? null,
    confidence: c.confidence,
    source_url: c.source_url ?? null,
    notes: c.notes ?? null,
  }
}
