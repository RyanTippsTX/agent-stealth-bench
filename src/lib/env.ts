/**
 * Public (publishable) env vars. They are inlined into the client bundle by Vite,
 * so only put values here that are safe to ship to browsers.
 * No fallbacks: a missing var throws a clear error at first use.
 */
function read(name: 'VITE_SUPABASE_URL' | 'VITE_SUPABASE_PUBLISHABLE_KEY'): string {
  const fromVite = (import.meta.env as Record<string, string | undefined>)[name]
  const fromProcess =
    typeof process !== 'undefined' && process.env ? process.env[name] : undefined
  const value = fromVite || fromProcess
  if (!value) {
    throw new Error(
      `Missing required env var ${name}. Set it in .env.local (see .env.example) or in the Vercel project settings.`,
    )
  }
  return value
}

export const getSupabaseUrl = () => read('VITE_SUPABASE_URL')
export const getSupabasePublishableKey = () => read('VITE_SUPABASE_PUBLISHABLE_KEY')
