/**
 * Server-only Postgres connection string (never VITE_-prefixed, so Vite never ships it to browsers).
 * All table access goes through the app server on this connection. No fallback: a missing var throws.
 */
export function getDatabaseUrl(): string {
  const value = typeof process !== 'undefined' ? process.env?.DATABASE_URL : undefined
  if (!value) {
    throw new Error('Missing required env var DATABASE_URL (server only). Set it in .env (see .env.example) or in the Vercel project settings.')
  }
  return value
}
