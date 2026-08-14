import { callClaude, errMsg } from '../_shared/ai.ts'
import { corsHeaders } from '../_shared/cors.ts'

// Turns the structured profile into a short, human, usable bio paragraph.

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const { profile } = await req.json()
    const system = [
      'You write the personal bio for a job seeker on Adwuma (any profession — use the candidate profile below).',
      'Return ONE short paragraph (120-200 words), plain text, no preamble, no markdown.',
      'Write like a real person, not a cover letter. Mention concrete skills and the readiness to relocate.',
      'Do not invent facts not present in the profile.',
    ].join('\n')
    const prompt = 'Candidate profile:\n' + JSON.stringify(profile, null, 2)
    const bio = await callClaude({ system, prompt, maxTokens: 500 })
    return new Response(JSON.stringify(bio.trim()), {
      headers: { ...corsHeaders, 'content-type': 'application/json' },
    })
  } catch (err) {
    return new Response(JSON.stringify({ error: errMsg(err) }), {
      status: 500,
      headers: corsHeaders,
    })
  }
})
