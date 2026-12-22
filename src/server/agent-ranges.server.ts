/**
 * Loads the address lists AI vendors publish for their agents (src/lib/agent-ranges.ts) and checks a
 * visitor's address against them.
 *
 * The lists are downloaded at runtime, never at build time, and kept in two layers like the IP lookups:
 *   1. a per-instance copy in memory (6 h), and
 *   2. the Postgres table agent_ip_lists, one row per source holding the file as it was served, so a
 *      parser fix applies to stored copies too.
 * A stored copy is used for a month, then downloaded again. When a download fails, the stored copy is
 * used however old it is and the source is retried at most once an hour; a source with no copy at all
 * is reported as not checked. Nothing here can fail a page load: without the table (a database the
 * migration has not reached yet) the lists live in memory only.
 */
import { getSql, withTimeout } from './sql.server'
import { isPrivateIp } from './ip-intel.server'
import { RANGE_SOURCES, matchEntries, parseSource, type AgentNetwork, type RangeEntry, type RangeSource } from '~/lib/agent-ranges'

const LIST_TTL_MS = 30 * 24 * 60 * 60 * 1000
const RETRY_MS = 60 * 60 * 1000
const MEM_TTL_MS = 6 * 60 * 60 * 1000
/** With a source missing, the in-memory copy is short-lived so the next attempt is not six hours away. */
const MEM_TTL_INCOMPLETE_MS = 10 * 60 * 1000
const FETCH_TIMEOUT_MS = 2500
const DB_TIMEOUT_MS = 1500
/** A page load waits this long for the lists; a slower first download finishes in the background. */
const WAIT_MS = 3000
const MAX_BODY = 300_000

interface Loaded {
  entries: RangeEntry[]
  fetchedAt: number
}
interface State {
  until: number
  lists: Map<string, Loaded>
  missing: string[]
}

let mem: State | null = null
let loading: Promise<State> | null = null

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200)

interface Row {
  source: string
  body: string | null
  fetched_at: string | null
  attempted_at: string | null
}

async function readRows(): Promise<Map<string, Row>> {
  try {
    const rows = await withTimeout(getSql()<Row[]>`select source, body, fetched_at, attempted_at from public.agent_ip_lists`, DB_TIMEOUT_MS)
    return new Map(rows.map((r) => [r.source, r]))
  } catch (e) {
    console.warn('agent_ip_lists read failed:', errMsg(e))
    return new Map()
  }
}

async function writeRow(source: string, body: string | null) {
  try {
    const sql = getSql()
    await withTimeout(
      body === null
        ? sql`insert into public.agent_ip_lists (source, attempted_at) values (${source}, now())
              on conflict (source) do update set attempted_at = excluded.attempted_at`
        : sql`insert into public.agent_ip_lists (source, body, fetched_at, attempted_at) values (${source}, ${body}, now(), now())
              on conflict (source) do update set body = excluded.body, fetched_at = excluded.fetched_at, attempted_at = excluded.attempted_at`,
      DB_TIMEOUT_MS,
    )
  } catch (e) {
    console.warn('agent_ip_lists write failed:', errMsg(e))
  }
}

async function download(src: RangeSource): Promise<string> {
  const res = await fetch(src.url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { accept: 'application/json, application/sail+toml, */*', 'user-agent': 'Mozilla/5.0 (compatible; address-list-refresh/1.0)' },
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const body = await res.text()
  if (body.length > MAX_BODY) throw new Error('file too large')
  return body
}

async function load(now: number): Promise<State> {
  const rows = await readRows()
  const lists = new Map<string, Loaded>()
  const refresh: RangeSource[] = []
  for (const src of RANGE_SOURCES) {
    const row = rows.get(src.id)
    const fetchedAt = row?.fetched_at ? Date.parse(row.fetched_at) : 0
    if (row?.body && fetchedAt) {
      try {
        lists.set(src.id, { entries: parseSource(src, row.body), fetchedAt })
      } catch (e) {
        console.warn(`agent_ip_lists: stored copy of ${src.id} did not parse:`, errMsg(e))
      }
    }
    const fresh = lists.has(src.id) && now - fetchedAt < LIST_TTL_MS
    const triedRecently = row?.attempted_at ? now - Date.parse(row.attempted_at) < RETRY_MS : false
    if (!fresh && !triedRecently) refresh.push(src)
  }
  await Promise.all(
    refresh.map(async (src) => {
      try {
        const body = await download(src)
        // parsing first: a file that is not what the source should serve never replaces a good copy
        lists.set(src.id, { entries: parseSource(src, body), fetchedAt: now })
        await writeRow(src.id, body)
      } catch (e) {
        console.warn(`agent_ip_lists: ${src.id} not refreshed:`, errMsg(e))
        await writeRow(src.id, null)
      }
    }),
  )
  const missing = RANGE_SOURCES.filter((s) => !lists.has(s.id)).map((s) => s.id)
  return { until: now + (missing.length ? MEM_TTL_INCOMPLETE_MS : MEM_TTL_MS), lists, missing }
}

function lists(now = Date.now()): Promise<State> {
  if (mem && now < mem.until) return Promise.resolve(mem)
  loading ??= load(now)
    .then((s) => (mem = s))
    .finally(() => {
      loading = null
    })
  return loading
}

/**
 * The published services whose addresses include `ip`; null for a missing or private address, which is
 * not looked up. `checked: 0` means the lists were not available in time for this request.
 */
export async function agentNetworkFor(ip: string | null): Promise<AgentNetwork | null> {
  if (!ip || isPrivateIp(ip)) return null
  let state: State | null = null
  try {
    state = await Promise.race([lists(), new Promise<null>((r) => setTimeout(() => r(null), WAIT_MS))])
  } catch (e) {
    console.warn('agent_ip_lists: load failed:', errMsg(e))
  }
  if (!state) return { checked: 0, missing: RANGE_SOURCES.map((s) => s.id), oldest: null, matches: [] }
  const loaded = Array.from(state.lists.values())
  const oldest = loaded.length ? new Date(Math.min(...loaded.map((l) => l.fetchedAt))).toISOString() : null
  return { checked: loaded.length, missing: state.missing, oldest, matches: matchEntries(ip, loaded.flatMap((l) => l.entries)) }
}

/** Test hook: forget the in-memory layer. */
export function clearAgentRangeMemory() {
  mem = null
  loading = null
}
