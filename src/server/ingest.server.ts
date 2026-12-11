/**
 * Server-side capture for the public run page. Everything here runs with the publishable key and
 * writes only through the token-validated RPCs.
 *
 * Abuse guard (this is a production database): malformed tokens are rejected before any DB call,
 * payloads are size-capped, event kinds are allow-listed, and IP lookups are cached per instance.
 */
import { getRequest } from '@tanstack/react-start/server'
import { getSupabaseAnonClient } from './supabase.server'
import type { IpIntel, ServerRequestData } from '~/lib/probe-types'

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

function isPrivateIp(ip: string) {
  return (
    ip === '::1' ||
    ip.startsWith('127.') ||
    ip.startsWith('10.') ||
    ip.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ||
    ip.startsWith('fc') ||
    ip.startsWith('fd') ||
    ip.startsWith('fe80') ||
    ip === '::ffff:127.0.0.1'
  )
}

// ---- IP intelligence (ipapi.is, free tier, no key). Cached per server instance. ----
const ipCache = new Map<string, { at: number; value: IpIntel }>()
const IP_TTL_MS = 6 * 60 * 60 * 1000

export async function lookupIp(ip: string | null): Promise<IpIntel | null> {
  if (!ip || isPrivateIp(ip)) return null
  const hit = ipCache.get(ip)
  if (hit && Date.now() - hit.at < IP_TTL_MS) return hit.value
  let value: IpIntel
  try {
    const res = await fetch(`https://api.ipapi.is/?q=${encodeURIComponent(ip)}`, {
      signal: AbortSignal.timeout(2500),
      headers: { accept: 'application/json' },
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const j: any = await res.json()
    if (j.error) throw new Error(String(j.error).slice(0, 120))
    value = {
      ok: true,
      provider: 'ipapi.is',
      isDatacenter: !!j.is_datacenter,
      isVpn: !!j.is_vpn,
      isProxy: !!j.is_proxy,
      isTor: !!j.is_tor,
      isAbuser: !!j.is_abuser,
      isMobile: !!j.is_mobile,
      isCrawler: j.is_crawler || false,
      asn: j.asn?.asn,
      asnOrg: j.asn?.org,
      asnType: j.asn?.type,
      company: j.company?.name,
      companyType: j.company?.type,
      datacenter: j.datacenter?.datacenter,
      country: j.location?.country,
      countryCode: j.location?.country_code,
      city: j.location?.city,
      timezone: j.location?.timezone,
    }
  } catch (e) {
    value = { ok: false, provider: 'ipapi.is', error: (e as Error).message }
    // cache failures briefly so a rate limit doesn't hammer the API
    ipCache.set(ip, { at: Date.now() - IP_TTL_MS + 60_000, value })
    return value
  }
  if (ipCache.size > 2000) ipCache.clear()
  ipCache.set(ip, { at: Date.now(), value })
  return value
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

export async function recordEvent(token: string, kind: string, data: Record<string, unknown>) {
  const { data: ok, error } = await getSupabaseAnonClient().rpc('record_run_event', {
    p_token: token,
    p_kind: kind,
    p_data: data,
  })
  if (error) console.error('record_run_event failed', kind, error.message)
  return !!ok && !error
}

export async function getRunTask(token: string): Promise<{ task_code: string; status: string } | null> {
  const { data, error } = await getSupabaseAnonClient().rpc('get_run_task', { p_token: token })
  if (error) {
    console.error('get_run_task failed', error.message)
    return null
  }
  return (data as any) ?? null
}

export async function completeRun(token: string, code: string, data: Record<string, unknown>) {
  const { data: res, error } = await getSupabaseAnonClient().rpc('complete_run', {
    p_token: token,
    p_typed_code: code.slice(0, 40),
    p_data: data,
  })
  if (error) return { ok: false as const, error: 'server_error' }
  return res as { ok: true; confirmation_code: string } | { ok: false; error: string }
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
