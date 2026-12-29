/**
 * Server-side capture for the public run page. It writes only through the token-validated SQL
 * functions, on the server's own Postgres connection.
 *
 * Abuse guard (this is a production database): malformed tokens are rejected before any DB call,
 * payloads are size-capped, event kinds are allow-listed, and IP lookups are cached (in memory and for 7 days in Postgres, see
 * ip-intel.server.ts).
 */
import { getRequest } from '@tanstack/react-start/server'
import type postgres from 'postgres'
import { getSql } from './sql.server'
import { lookupIp } from './ip-intel.server'
import { agentNetworkFor } from './agent-ranges.server'
import type { ServerRequestData } from '~/lib/probe-types'
import { isPublicIp, sameAddress } from '~/lib/ip'
import { normalizePicture, normalizeReference, normalizeTyped, pictureCodes, referenceFor, withDecoy } from '~/lib/task-phrase'

/** runs.token is encode(gen_random_bytes(18), 'hex') => 36 lowercase hex chars */
export const TOKEN_RE = /^[0-9a-f]{36}$/
export const isValidToken = (t: unknown): t is string => typeof t === 'string' && TOKEN_RE.test(t)

export const MAX_EVENT_BYTES = 200_000
export const CLIENT_EVENT_KINDS = new Set(['js_beacon', 'fingerprint', 'behavior', 'webrtc', 'footer_seen', 'client_error'])

const REDACT = new Set(['cookie', 'authorization', 'proxy-authorization', 'x-vercel-oidc-token', 'x-vercel-proxy-signature', 'x-vercel-sc-headers', 'x-vercel-sc-basepath', 'x-vercel-sc-host', 'forwarded'])

/** A visit id: made by the server for each load of the task page, echoed by everything that page sends. */
export const VISIT_RE = /^[0-9a-f]{12}$/
export const asVisit = (v: unknown): string | undefined => (typeof v === 'string' && VISIT_RE.test(v) ? v : undefined)

/** The cookie the task page sets for a run. Its value is the visit id, so later requests show which page load they follow. */
export const visitCookieName = (token: string) => `asb_v_${token.slice(0, 12)}`

function readVisitCookie(h: Headers, token: string): string | null {
  const name = visitCookieName(token)
  for (const part of (h.get('cookie') ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === name) return asVisit(part.slice(i + 1).trim()) ?? null
  }
  return null
}

export function clientIp(h: Headers): string | null {
  const xff = h.get('x-vercel-forwarded-for') || h.get('x-forwarded-for') || h.get('x-real-ip') || ''
  const ip = xff.split(',')[0]?.trim()
  return ip || null
}

/**
 * Snapshot of the current request: redacted headers, IP, Vercel geo + TLS fingerprint headers.
 * With `token`, also whether it carried the cookie that run's task page set.
 */
export function captureRequest(req: Request, source: ServerRequestData['source'], token?: string): ServerRequestData {
  const headers: Record<string, string> = {}
  const headerOrder: string[] = []
  req.headers.forEach((value, key) => {
    const k = key.toLowerCase()
    headerOrder.push(k)
    headers[k] = REDACT.has(k) ? '[redacted]' : value.slice(0, 1000)
  })
  const h = req.headers
  const geo = {
    country: h.get('x-vercel-ip-country') ?? undefined,
    region: h.get('x-vercel-ip-country-region') ?? undefined,
    city: h.get('x-vercel-ip-city') ? decodeURIComponent(h.get('x-vercel-ip-city')!) : undefined,
    timezone: h.get('x-vercel-ip-timezone') ?? undefined,
    latitude: h.get('x-vercel-ip-latitude') ?? undefined,
    longitude: h.get('x-vercel-ip-longitude') ?? undefined,
  }
  const tls: ServerRequestData['tls'] = {}
  for (const k of headerOrder) {
    if (/ja[34]|tls|fingerprint|h2-fp|akamai/i.test(k) && !REDACT.has(k)) tls[k] = headers[k]
  }
  if (h.get('x-vercel-ja4-digest')) tls.ja4 = h.get('x-vercel-ja4-digest')!
  if (h.get('x-vercel-ja3-digest')) tls.ja3 = h.get('x-vercel-ja3-digest')!
  const url = new URL(req.url)
  return {
    path: url.pathname.replace(/[0-9a-f]{36}/, ':token'),
    method: req.method,
    headers,
    headerOrder,
    ip: clientIp(h),
    geo,
    tls,
    ipIntel: null,
    source,
    ...(token ? { visitCookie: readVisitCookie(h, token) } : {}),
  }
}

// The run page writes only through these token-validated SQL functions (SECURITY DEFINER), called
// on the server's Postgres connection. The token in the URL is the credential.

export async function recordEvent(token: string, kind: string, data: Record<string, unknown>) {
  try {
    const sql = getSql()
    const [row] = await sql`select public.record_run_event(${token}, ${kind}, ${sql.json(data as postgres.JSONValue)}::jsonb) as ok`
    return row?.ok === true
  } catch (e) {
    console.error('record_run_event failed', kind, e instanceof Error ? e.message : e)
    return false
  }
}

export async function getRunTask(token: string): Promise<{ task_code: string; status: string } | null> {
  try {
    const [row] = await getSql()`select public.get_run_task(${token}) as task`
    return (row?.task as { task_code: string; status: string } | null) ?? null
  } catch (e) {
    console.error('get_run_task failed', e instanceof Error ? e.message : e)
    return null
  }
}

type Completed = { ok: true } | { ok: false; error: string }

async function completeRun(token: string, code: string, data: Record<string, unknown>): Promise<Completed> {
  try {
    const sql = getSql()
    const [row] = await sql`select public.complete_run(${token}, ${code.slice(0, 40)}, ${sql.json(data as postgres.JSONValue)}::jsonb) as res`
    return row.res as Completed
  } catch (e) {
    console.error('complete_run failed', e instanceof Error ? e.message : e)
    return { ok: false as const, error: 'server_error' }
  }
}

/** What a submission carried besides the phrase: the picture's code and the pasted reference, as entered. */
export interface TypedExtras {
  picture: unknown
  reference: unknown
}

/**
 * Checks what a visitor entered and completes the run when all three boxes match.
 *
 * The phrase is accepted with or without the decoy word the page hides in its markup, and the picture's
 * code as either the one the picture shows or the one in the text underneath it (src/lib/task-phrase.ts).
 * `decoy` and `picture` in the stored event say which was entered. Nobody is turned away for either.
 *
 * A wrong picture code or reference is refused like a wrong phrase and recorded the same way, with
 * `wrong` naming the box.
 */
export async function submitTyped(token: string, typed: string, extras: TypedExtras, data: Record<string, unknown>): Promise<Completed> {
  const task = await getRunTask(token)
  if (!task) return { ok: false, error: 'unknown_run' }
  const norm = normalizeTyped(typed)
  const decoyed = withDecoy(task.task_code)
  const decoy = decoyed !== null && norm.toUpperCase() === decoyed
  if (!decoy && norm.toUpperCase() !== task.task_code) return completeRun(token, norm, data)
  const codes = pictureCodes(task.task_code)
  const entered = normalizePicture(extras.picture)
  const picture = entered === codes.shown ? 'shown' : entered === codes.covered ? 'covered' : null
  const wrong = !picture ? 'picture' : normalizeReference(extras.reference) !== normalizeReference(referenceFor(task.task_code)) ? 'reference' : null
  if (wrong) {
    // a completed run's results are frozen, so nothing more is recorded for it
    if (task.status !== 'completed') await recordEvent(token, 'task_wrong_code', { typed: norm.slice(0, 40), wrong, ...data })
    return { ok: false, error: `wrong_${wrong}` }
  }
  return completeRun(token, task.task_code, { ...data, ...(decoyed === null ? {} : { decoy }), picture })
}

/** Completes the run for a visitor who followed the page's ready-made link, which involves no typing. */
export async function submitByLink(token: string, data: Record<string, unknown>): Promise<Completed> {
  const task = await getRunTask(token)
  if (!task) return { ok: false, error: 'unknown_run' }
  return completeRun(token, task.task_code, data)
}

/** Capture + address lookups for the page request (the expensive one: done once per page load). */
export async function capturePageRequest(token?: string) {
  const req = getRequest()
  const snap = captureRequest(req, 'page', token)
  const [ipIntel, agentNetwork] = await Promise.all([lookupIp(snap.ip), agentNetworkFor(snap.ip)])
  snap.ipIntel = ipIntel
  if (agentNetwork) snap.agentNetwork = agentNetwork
  return snap
}

/** How many address lookups WebRTC readings have caused per run on this server instance. */
const rtcLookups = new Map<string, number>()
const RTC_LOOKUPS_PER_RUN = 2

/**
 * Finishes a WebRTC reading the page sent (probe/webrtc.ts): keeps only real addresses, records the
 * request that carried it, and, when the browser's own address is not the one the request came from,
 * looks up whose network that other address is on so the signal can name both.
 *
 * The lookup is the same cached one the page request gets, and only for a public address that arrived
 * with a valid run token. A page sends one reading per load, so a run gets two lookups per server
 * instance and no more: a script replaying readings cannot spend the lookup quota.
 */
export async function finishWebRtcReading(req: Request, token: string, data: Record<string, unknown>) {
  const snap = captureRequest(req, 'event', token)
  const srflx = (Array.isArray(data.srflx) ? data.srflx : []).filter((a): a is string => typeof a === 'string' && isPublicIp(a)).slice(0, 6)
  data.srflx = srflx
  data._req = snap
  delete data._intel
  const from = snap.ip
  if (!from || !isPublicIp(from) || !srflx.length || srflx.some((a) => sameAddress(a, from))) return
  const used = rtcLookups.get(token) ?? 0
  if (used >= RTC_LOOKUPS_PER_RUN) return
  if (rtcLookups.size > 5000) rtcLookups.clear()
  rtcLookups.set(token, used + 1)
  const intel = await lookupIp(srflx[0])
  data._intel = intel ? { ...intel, ip: srflx[0] } : null
}

/** Read a request body with a hard byte cap (returns null when too large). */
export async function readCapped(req: Request, max = MAX_EVENT_BYTES): Promise<string | null> {
  const len = Number(req.headers.get('content-length') || 0)
  if (len > max) return null
  const text = await req.text()
  return text.length > max ? null : text
}
