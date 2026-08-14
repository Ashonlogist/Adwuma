import { corsHeaders } from '../_shared/cors.ts'
import { errMsg } from '../_shared/ai.ts'
import { resolveCompanyWebsite } from '../_shared/company-resolve.ts'

// Resolves a company name to its likely official website. Interactive path:
// free search tiers (DuckDuckGo, Wikidata) then the LLM as a last resort.

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const { name, country } = await req.json()
    if (!name) return new Response(JSON.stringify({ error: 'name required' }), { status: 400, headers: corsHeaders })

    const website = await resolveCompanyWebsite(name, country, { useAi: true })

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
