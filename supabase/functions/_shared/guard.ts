// Guards scheduled ingestion functions so they can only be triggered by
// Supabase's pg_cron (which authenticates as the service role) or by an admin
// with the configured cron secret.

export function isScheduledRequest(req: Request): boolean {
  const auth = req.headers.get('authorization') ?? ''
  const secret = Deno.env.get('ADUMA_CRON_SECRET')
  const cron = req.headers.get('x-adwuma-cron-secret')
  if (secret && cron === secret) return true
  if (auth.startsWith('Bearer ')) {
    const token = auth.slice('Bearer '.length)
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    return Boolean(serviceKey && token === serviceKey)
  }
  return false
}
