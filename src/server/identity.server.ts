import { getSupabaseServerClient } from './supabase.server'

/**
 * Who is logged in, as the rest of the app sees it: a provider name and that provider's user id.
 * Login is optional and replaceable; the app's own `owners` table holds the data, and an account is
 * just one kind of credential for an owner (`<provider>:<user id>`).
 */
export interface AuthUser {
  provider: 'supabase'
  id: string
  email: string
}

export async function getAuthUser(): Promise<AuthUser | null> {
  const { data } = await getSupabaseServerClient().auth.getUser()
  return data.user ? { provider: 'supabase', id: data.user.id, email: data.user.email ?? '' } : null
}

/** The owner_credentials key for an account. */
export const authKey = (u: Pick<AuthUser, 'provider' | 'id'>) => `${u.provider}:${u.id}`
