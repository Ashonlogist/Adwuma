import { getSupabaseAdmin } from './supabase.ts'

// Validates the user JWT sent in the Authorization header (Supabase JS clients
// attach the signed-in user's token automatically). Returns the user id, or
// null when the request is not from an authenticated user.
export async function getUserFromRequest(req: Request): Promise<{ id: string } | null> {
  const auth = req.headers.get('authorization') ?? ''
  if (!auth.startsWith('Bearer ')) return null
  const token = auth.slice('Bearer '.length).trim()
  if (!token) return null
  try {
    const sb = getSupabaseAdmin()
    const { data, error } = await sb.auth.getUser(token)
    if (error || !data.user) return null
    return { id: data.user.id }
  } catch {
    return null
  }
}
