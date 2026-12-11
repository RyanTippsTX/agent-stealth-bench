import { createServerClient } from '@supabase/ssr'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { getCookies, setCookie } from '@tanstack/react-start/server'
import { getSupabasePublishableKey, getSupabaseUrl } from '~/lib/env'

/** Cookie-based Supabase client acting as the signed-in user (RLS applies). */
export function getSupabaseServerClient() {
  return createServerClient(getSupabaseUrl(), getSupabasePublishableKey(), {
    cookies: {
      getAll() {
        return Object.entries(getCookies()).map(([name, value]) => ({ name, value }))
      },
      setAll(cookies) {
        for (const c of cookies) setCookie(c.name, c.value, c.options)
      },
    },
  })
}

// Untyped (no generated DB types): RPC args/results are validated at the call sites.
let anon: SupabaseClient<any> | null = null
/**
 * Anonymous client used by the public run page. It can only call the token-validated
 * SECURITY DEFINER RPCs (record_run_event, get_run_task, complete_run).
 */
export function getSupabaseAnonClient(): SupabaseClient<any> {
  if (!anon) {
    anon = createClient<any>(getSupabaseUrl(), getSupabasePublishableKey(), {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
  }
  return anon
}
