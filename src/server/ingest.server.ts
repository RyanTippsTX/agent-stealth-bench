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
import type { ServerRequestData } from '~/lib/probe-types'

/** runs.token is encode(gen_random_bytes(18), 'hex') => 36 lowercase hex chars */
export const TOKEN_RE = /^[0-9a-f]{36}$/
export const isValidToken = (t: unknown): t is string => typeof t === 'string' && TOKEN_RE.test(t)

export const MAX_EVENT_BYTES = 200_000
export const CLIENT_EVENT_KINDS = new Set(['js_beacon', 'fingerprint', 'behavior', 'footer_seen', 'client_error'])

const REDACT = new Set(['cookie', 'authorization', 'proxy-authorization', 'x-vercel-oidc-token', 'x-vercel-proxy-signature', 'x-vercel-sc-headers', 'x-vercel-sc-basepath', 'x-vercel-sc-host', 'forwarded'])

export function clientIp(h: Headers): string | null {
  const xff = h.get('x-vercel-forwarded-for') || h.get('x-forwarded-for') || h.get('x-real-ip') || ''
  const ip = xff.split(',')[0]?.trim()
  return ip || null
}

/** Snapshot of the current request: redacted headers, IP, Vercel geo + TLS fingerprint headers. */
export function captureRequest(req: Request, source: ServerRequestData['source']): ServerRequestData {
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

export async function completeRun(token: string, code: string, data: Record<string, unknown>) {
  try {
    const sql = getSql()
    const [row] = await sql`select public.complete_run(${token}, ${code.slice(0, 40)}, ${sql.json(data as postgres.JSONValue)}::jsonb) as res`
    return row.res as { ok: true; confirmation_code: string } | { ok: false; error: string }
  } catch (e) {
    console.error('complete_run failed', e instanceof Error ? e.message : e)
    return { ok: false as const, error: 'server_error' }
  }
}

/** Capture + IP lookup for the page request (the expensive one: done once per page load). */
export async function capturePageRequest() {
  const req = getRequest()
  const snap = captureRequest(req, 'page')
  snap.ipIntel = await lookupIp(snap.ip)
  return snap
}

/** Read a request body with a hard byte cap (returns null when too large). */
export async function readCapped(req: Request, max = MAX_EVENT_BYTES): Promise<string | null> {
  const len = Number(req.headers.get('content-length') || 0)
  if (len > max) return null
  const text = await req.text()
  return text.length > max ? null : text
}
