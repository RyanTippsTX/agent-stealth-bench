/**
 * Read-only look at runs in the app's database, analysed with this checkout's own code (so a change to the
 * scoring can be tried on stored runs before it ships). Every query runs inside one READ ONLY transaction.
 * IP addresses are masked in what it prints.
 *
 *   node scripts/validation/read-runs.mjs [N]                 the N most recently created runs (default 5)
 *   node scripts/validation/read-runs.mjs '#27' '#28'          runs by their number on the dashboard
 *   ... --evidence id1,id2     also print the evidence for the named signals
 *   ... --raw kind1,kind2      also print the raw events of the named kinds
 *
 * Needs DATABASE_URL (in the environment or the repo's .env). Dev, previews and production share one
 * database, so this reads production data. With ASB_USER_COOKIE set too, only that owner's runs are read
 * (run numbers are per owner); without it, runs of every user.
 */
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import postgres from 'postgres'
import { createServer } from 'vite'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
try {
  process.loadEnvFile(`${ROOT}/.env`)
} catch {}

const args = process.argv.slice(2)
const listArg = (flag) => {
  const i = args.indexOf(flag)
  return new Set(i >= 0 ? (args[i + 1] ?? '').split(',') : [])
}
const evidenceFor = listArg('--evidence')
const rawKinds = listArg('--raw')
const numbers = args.filter((a) => /^#\d+$/.test(a)).map((a) => Number(a.slice(1)))
const limit = Number(args.find((a) => /^\d+$/.test(a)) ?? 5)

const cookie = process.env.ASB_USER_COOKIE?.trim()
const ownerHash = cookie ? createHash('sha256').update(cookie).digest('hex') : null
const url = process.env.DATABASE_URL?.trim()
if (!url) {
  console.error('DATABASE_URL is not set.')
  process.exit(2)
}

const mask = (s) =>
  String(s)
    .replace(/(?<![/\d.])\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '<ipv4>')
    .replace(/\b(?:[0-9a-f]{1,4}:){3,7}[0-9a-f:]+\b/gi, '<ipv6>')

const server = await createServer({
  configFile: false,
  root: ROOT,
  logLevel: 'error',
  appType: 'custom',
  resolve: { alias: { '~': `${ROOT}/src` } },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
})
const sql = postgres(url, {
  prepare: false,
  max: 1,
  idle_timeout: 5,
  connect_timeout: 10,
  types: {
    date: { to: 1184, from: [1082, 1114, 1184], serialize: (x) => new Date(x).toISOString(), parse: (x) => new Date(x).toISOString() },
    bigint: { to: 20, from: [20], serialize: (x) => String(x), parse: (x) => Number(x) },
  },
})

try {
  const { analyzeRun, SIGNALS_BY_ID } = await server.ssrLoadModule('/src/lib/signals/index.ts')
  const { runs, events } = await sql.begin('read only', async (tx) => {
    const owner = ownerHash ? tx`and user_id = (select id from public.users where token_hash = ${ownerHash})` : tx``
    const runs = numbers.length
      ? await tx`select * from public.runs where number in ${tx(numbers)} ${owner} order by created_at desc`
      : await tx`select * from public.runs where true ${owner} order by created_at desc limit ${limit}`
    const events = runs.length ? await tx`select * from public.run_events where run_id in ${tx(runs.map((r) => r.id))} order by id` : []
    return { runs, events }
  })
  console.log(ownerHash ? "Reading the owner's runs (ASB_USER_COOKIE)." : 'Reading runs of every user.')
  if (!runs.length) console.log('No runs found.')

  for (const run of [...runs].reverse()) {
    const evs = events.filter((e) => e.run_id === run.id)
    const a = analyzeRun(run, evs)
    const kinds = {}
    for (const e of evs) kinds[e.kind] = (kinds[e.kind] ?? 0) + 1
    console.log('\n' + '='.repeat(100))
    console.log(`#${run.number}  "${run.title}"  [${run.status}]  user ${run.user_id.slice(0, 8)}…`)
    console.log(`created ${run.created_at}  started ${run.started_at}  completed ${run.completed_at}`)
    if (run.notes) console.log(`notes: ${mask(run.notes.slice(0, 600))}`)
    console.log(`events: ${Object.entries(kinds).map(([k, n]) => `${k}×${n}`).join(', ')}`)
    console.log(`STEALTH ${a.verdict.score}  "${a.verdict.label}"  caught at ${a.verdict.caughtAt}   pass ${a.counts.pass} · warn ${a.counts.warn} · fail ${a.counts.fail} · info ${a.counts.info} · n/a ${a.counts.na}`)
    console.log(`observed client: ${mask(JSON.stringify(a.observed))}`)
    console.log(`visits: ${mask(JSON.stringify(a.visits))}`)
    for (const status of ['fail', 'warn', 'info', 'na']) {
      const list = a.signals.filter((s) => s.status === status)
      if (!list.length) continue
      console.log(`\n  ${status.toUpperCase()} (${list.length})`)
      for (const s of list) console.log(`    [w${SIGNALS_BY_ID[s.id].weight}] ${s.id}: ${mask(s.summary)}`)
    }
    console.log(`\n  PASS (${a.counts.pass}): ${a.signals.filter((s) => s.status === 'pass').map((s) => s.id).join(' ')}`)
    if (rawKinds.size) for (const e of evs) if (rawKinds.has(e.kind)) console.log(`\n  raw ${e.kind} @${e.created_at}\n  ${mask(JSON.stringify(e.data)).slice(0, 6000)}`)
    for (const s of a.signals) if (evidenceFor.has(s.id)) console.log(`\n  evidence ${s.id} [${s.status}] ${mask(s.summary)}\n  ${mask(JSON.stringify(s.evidence ?? null))}`)
  }
} finally {
  await sql.end({ timeout: 5 })
  await server.close()
}
