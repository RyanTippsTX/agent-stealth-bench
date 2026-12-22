/**
 * Local throwaway Postgres for development and e2e: PGlite (in memory) behind a Postgres socket.
 * Bootstraps what Supabase provides (roles, the extensions schema with pgcrypto), applies every
 * file in supabase/migrations in order, checks the access rules, then serves until stopped.
 *
 *   node scripts/local-db.mjs [--port 54329]
 *   DATABASE_URL=postgres://postgres@127.0.0.1:54329/postgres
 *
 * Never point this at, or copy data from, the production database.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'

const portArg = process.argv.indexOf('--port')
const port = portArg > 0 ? Number(process.argv[portArg + 1]) : 54329
const dir = join(import.meta.dirname, '..', 'supabase', 'migrations')

const db = await PGlite.create({ extensions: { pgcrypto } })
await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create role agent_stealth_bench_backend login in role service_role;
  create schema extensions;
  create extension pgcrypto with schema extensions;
`)
for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
  await db.exec(readFileSync(join(dir, f), 'utf8'))
  console.log('applied', f)
}

// Access checks: the backend role can work, browsers' roles can't see anything.
async function as(role, q) {
  await db.exec(`set role ${role}`)
  try {
    return await db.query(q)
  } finally {
    await db.exec('reset role')
  }
}
const denied = async (role, q) => as(role, q).then(() => false, (e) => /permission denied/.test(e.message))
for (const role of ['anon', 'authenticated']) {
  for (const t of ['users', 'runs', 'run_events', 'ip_reputation_cache', 'agent_ip_lists']) {
    if (!(await denied(role, `select 1 from public.${t}`))) throw new Error(`${role} can read ${t}`)
  }
  if (!(await denied(role, `select public.get_run_task('x')`))) throw new Error(`${role} can call get_run_task`)
}
await as('agent_stealth_bench_backend', `
  with u as (insert into public.users (token_hash) values (repeat('a', 64)) returning id)
  insert into public.runs (user_id, number, title, prompt, prompt_template, task_code) select id, 1, 'Run #1', 'p', 't', 'AMBER FALCON RIDGE 42' from u`)
const rec = await as('agent_stealth_bench_backend', `select public.record_run_event((select token from public.runs limit 1), 'js_beacon', '{}') as ok`)
const evs = await as('agent_stealth_bench_backend', 'select count(*)::int as n from public.run_events')
if (!rec.rows[0].ok || evs.rows[0].n !== 1) throw new Error('backend role could not record and read an event')
// the backend role keeps the vendors' address lists: insert, update in place, read back
await as('agent_stealth_bench_backend', `insert into public.agent_ip_lists (source, attempted_at) values ('check', now())`)
await as('agent_stealth_bench_backend', `
  insert into public.agent_ip_lists (source, body, fetched_at, attempted_at) values ('check', '{}', now(), now())
  on conflict (source) do update set body = excluded.body, fetched_at = excluded.fetched_at, attempted_at = excluded.attempted_at`)
const lists = await as('agent_stealth_bench_backend', `select body from public.agent_ip_lists where source = 'check'`)
if (lists.rows[0]?.body !== '{}') throw new Error('backend role could not store and read an address list')
await as('agent_stealth_bench_backend', `delete from public.agent_ip_lists`)
await as('agent_stealth_bench_backend', 'delete from public.runs')
const left = await as('agent_stealth_bench_backend', 'select count(*)::int as n from public.run_events')
if (left.rows[0].n !== 0) throw new Error('deleting a run did not delete its events')
await db.exec('truncate public.users cascade')
console.log('access checks passed')

const server = new PGLiteSocketServer({ db, port, host: '127.0.0.1', maxConnections: 20 })
await server.start()
console.log(`ready: DATABASE_URL=postgres://postgres@127.0.0.1:${port}/postgres`)
process.on('SIGINT', async () => {
  await server.stop()
  await db.close()
  process.exit(0)
})
