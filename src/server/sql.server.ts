import postgres from 'postgres'
import { getDatabaseUrl } from '~/lib/env'

/**
 * The server's only path to the database: a direct Postgres connection as the app's backend role.
 * Ownership is checked in the queries themselves (every owner-scoped query filters by owner_id);
 * browsers never talk to the database.
 *
 * Timestamps come back as ISO strings and int8 as numbers, matching the shapes the app already uses.
 */
let client: postgres.Sql | null = null

export function getSql(): postgres.Sql {
  if (!client) {
    client = postgres(getDatabaseUrl(), {
      // Supabase's transaction pooler (and serverless in general) doesn't support prepared statements
      prepare: false,
      // one connection per server instance: the usual setting for serverless functions behind a pooler
      max: 1,
      idle_timeout: 20,
      connect_timeout: 10,
      types: {
        date: {
          to: 1184,
          from: [1082, 1114, 1184],
          serialize: (x: Date | string) => (x instanceof Date ? x : new Date(x)).toISOString(),
          parse: (x: string) => new Date(x).toISOString(),
        },
        bigint: {
          to: 20,
          from: [20],
          serialize: (x: number | bigint) => String(x),
          parse: (x: string) => Number(x),
        },
      },
    })
  }
  return client
}

/** Rejects after `ms` (the query itself is not cancelled). For best-effort calls like the IP cache. */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms))])
}
