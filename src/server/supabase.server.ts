import { createServerClient } from '@supabase/ssr'
import { getCookies, setCookie } from '@tanstack/react-start/server'
import { getSupabasePublishableKey, getSupabaseUrl } from '~/lib/env'

/**
 * Cookie-based Supabase client, used ONLY for authentication (sign in, sign up, sign out, "who is
 * this"). It never reads or writes tables: all data goes through the server's Postgres connection
 * (sql.server.ts). Swapping auth providers means replacing this file, identity.server.ts and
 * auth.functions.ts.
 */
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
