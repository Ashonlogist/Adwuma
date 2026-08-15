import { discoverContacts } from '../_shared/contact-discovery.ts'
import { corsHeaders } from '../_shared/cors.ts'
import { errMsg } from '../_shared/ai.ts'

// Contact discovery for one company, triggered from the browser (Match & Draft
// flow). The crawl itself lives in _shared/contact-discovery.ts so the
// scheduled background job can reuse it.

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const { company } = await req.json()
    if (!company?.website) {
      return new Response(JSON.stringify({ error: 'company.website required' }), { status: 400, headers: corsHeaders })
    }
    const contacts = await discoverContacts(company)
    return new Response(JSON.stringify(contacts), {
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: errMsg(err) }), { status: 500, headers: corsHeaders })
  }
})
