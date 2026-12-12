/**
 * IP reputation lookup, shared by the public run page (/r/$token) and /signals.
 *
 * Two cache layers sit in front of the free, keyless providers:
 *   1. a per-instance in-memory map (6 h), and
 *   2. a 7-day Supabase table, read and written only through the SECURITY DEFINER RPCs
 *      get_ip_reputation_cache / upsert_ip_reputation_cache (publishable key, no service role).
 *
 * The Supabase layer stores the provider's raw JSON, not our parsed IpIntel, so a parser change
 * applies to cached rows too:
 *   - ip-api.com: the raw response as-is (it carries `status: 'success'`).
 *   - ipapi.is fallback: tagged as `{ source: 'ipapi.is', raw }`.
 * Failed lookups are never written. Any cache read/write problem logs a warning and falls back to
 * the live lookup, so the pages never break because of the cache.
 */
import { getSupabaseAnonClient } from './supabase.server'
import type { IpIntel } from '~/lib/probe-types'

export function isPrivateIp(ip: string) {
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

// Primary: ip-api.com (hosting / proxy / mobile flags; free tier is HTTP-only, 45 req/min).
// Fallback: ipapi.is anonymous tier (no flags since 2026-09, so hosting is inferred from ASN/company/hostname).
const memCache = new Map<string, { at: number; value: IpIntel }>()
const MEM_TTL_MS = 6 * 60 * 60 * 1000
const CACHE_RPC_TIMEOUT_MS = 1500

const HOSTING_RE =
  /amazon|aws|google|microsoft|azure|digitalocean|hetzner|ovh|linode|akamai|cloudflare|oracle|alibaba|tencent|vultr|choopa|scaleway|leaseweb|contabo|m247|datacamp|hostinger|fly\.io|render|vercel|netlify|fastly|zscaler|cdn77|kamatera|hostwinds|ionos|godaddy|colocrossing|psychz|quadranet|serverius|hivelocity|equinix|rackspace|ubiquity|packet|latitude|gcore|g-core|hosting|datacenter|data center|server|cloud|vps|compute|colo/i
const VPN_RE = /mullvad|nordvpn|proton|private internet access|expressvpn|surfshark|ipvanish|cyberghost|windscribe|hide\.me|purevpn|tunnelbear|\bvpn\b/i
const asnNum = (s: string | undefined) => {
  const m = s?.match(/AS(\d+)/)
  return m ? Number(m[1]) : undefined
}

/** A provider's raw JSON plus what we parsed from it. `cachePayload` is what goes into Supabase. */
interface ProviderResult {
  value: IpIntel
  cachePayload: Record<string, unknown>
}

const IPAPI_IS_TAG = 'ipapi.is'

export function parseIpApiCom(j: any): IpIntel {
  const label = `${j.isp ?? ''} ${j.org ?? ''} ${j.as ?? ''}`
  return {
    ok: true,
    provider: 'ip-api.com',
    isDatacenter: !!j.hosting,
    isProxy: !!j.proxy,
    isVpn: VPN_RE.test(label),
    isMobile: !!j.mobile,
    asn: asnNum(j.as),
    asnOrg: j.asname ?? j.as,
    company: j.org || j.isp,
    country: j.country,
    countryCode: j.countryCode,
    city: j.city,
    timezone: j.timezone,
  }
}

export function parseIpapiIs(j: any): IpIntel {
  const asnStr = typeof j.asn === 'string' ? j.asn : j.asn?.org
  const label = `${typeof j.company === 'string' ? j.company : j.company?.name ?? ''} ${asnStr ?? ''} ${j.hostname ?? ''}`
  const residentialHost = /\b(res|dsl|cable|fios|dhcp|dyn|pool|broadband|ftth|home)\b|comcast|spectrum|verizon|att\.net|cox\.net/i.test(j.hostname ?? '')
  return {
    ok: true,
    provider: 'ipapi.is (anonymous tier, hosting inferred from ASN)',
    isDatacenter: typeof j.is_datacenter === 'boolean' ? j.is_datacenter : !residentialHost && HOSTING_RE.test(label),
    isVpn: typeof j.is_vpn === 'boolean' ? j.is_vpn : VPN_RE.test(label),
    isProxy: !!j.is_proxy,
    isTor: !!j.is_tor,
    isAbuser: !!j.is_abuser,
    asn: typeof j.asn === 'object' ? j.asn?.asn : asnNum(asnStr),
    asnOrg: asnStr,
    company: typeof j.company === 'string' ? j.company : j.company?.name,
    country: j.country ?? j.location?.country,
    city: j.city ?? j.location?.city,
    timezone: j.timezone ?? j.location?.timezone,
  }
}

/** Turn a cached Supabase payload back into IpIntel; null for a shape we don't recognise. */
export function parseCachedPayload(payload: unknown): IpIntel | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null
  const p = payload as Record<string, any>
  if (p.source === IPAPI_IS_TAG && p.raw && typeof p.raw === 'object') return parseIpapiIs(p.raw)
  if (p.status === 'success') return parseIpApiCom(p)
  return null
}

async function fromIpApiCom(ip: string): Promise<ProviderResult> {
  const fields = 'status,message,country,countryCode,city,timezone,isp,org,as,asname,mobile,proxy,hosting'
  const res = await fetch(`http://ip-api.com/json/${encodeURIComponent(ip)}?fields=${fields}`, { signal: AbortSignal.timeout(2000) })
  if (!res.ok) throw new Error(`ip-api.com HTTP ${res.status}`)
  const j: any = await res.json()
  if (j?.status !== 'success') throw new Error(`ip-api.com: ${j?.message ?? 'failed'}`)
  return { value: parseIpApiCom(j), cachePayload: j }
}

async function fromIpapiIs(ip: string): Promise<ProviderResult> {
  const res = await fetch(`https://api.ipapi.is/?q=${encodeURIComponent(ip)}`, { signal: AbortSignal.timeout(2500) })
  if (!res.ok) throw new Error(`ipapi.is HTTP ${res.status}`)
  const j: any = await res.json()
  if (!j || typeof j !== 'object') throw new Error('ipapi.is: empty response')
  if (j.error) throw new Error(String(j.error).slice(0, 120))
  return { value: parseIpapiIs(j), cachePayload: { source: IPAPI_IS_TAG, raw: j } }
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200)

async function readSupabaseCache(ip: string): Promise<IpIntel | null> {
  try {
    const { data, error } = await getSupabaseAnonClient()
      .rpc('get_ip_reputation_cache', { p_ip: ip })
      .abortSignal(AbortSignal.timeout(CACHE_RPC_TIMEOUT_MS))
    if (error) {
      console.warn('ip_reputation_cache read failed:', error.message)
      return null
    }
    if (data == null) return null
    const parsed = parseCachedPayload(data)
    if (!parsed) console.warn('ip_reputation_cache: unrecognised cached payload, refetching')
    return parsed
  } catch (e) {
    console.warn('ip_reputation_cache read failed:', errMsg(e))
    return null
  }
}

async function writeSupabaseCache(ip: string, payload: Record<string, unknown>) {
  try {
    const { data, error } = await getSupabaseAnonClient()
      .rpc('upsert_ip_reputation_cache', { p_ip: ip, p_payload: payload })
      .abortSignal(AbortSignal.timeout(CACHE_RPC_TIMEOUT_MS))
    if (error) console.warn('ip_reputation_cache write failed:', error.message)
    else if (data !== true) console.warn('ip_reputation_cache write rejected (ip or payload out of bounds)')
  } catch (e) {
    console.warn('ip_reputation_cache write failed:', errMsg(e))
  }
}

export async function lookupIp(ip: string | null): Promise<IpIntel | null> {
  if (!ip || isPrivateIp(ip)) return null
  const hit = memCache.get(ip)
  if (hit && Date.now() - hit.at < MEM_TTL_MS) return hit.value

  const remember = (value: IpIntel, at = Date.now()) => {
    if (memCache.size > 2000) memCache.clear()
    memCache.set(ip, { at, value })
  }

  const cached = await readSupabaseCache(ip)
  if (cached) {
    remember(cached)
    return cached
  }

  let result: ProviderResult
  try {
    result = await fromIpApiCom(ip)
  } catch (e1) {
    try {
      result = await fromIpapiIs(ip)
    } catch (e2) {
      const value: IpIntel = { ok: false, provider: 'ip-api.com + ipapi.is', error: `${errMsg(e1)}; ${errMsg(e2)}` }
      // Remember failures in memory for a minute so a rate limit doesn't hammer the APIs. Never in Supabase.
      remember(value, Date.now() - MEM_TTL_MS + 60_000)
      return value
    }
  }
  await writeSupabaseCache(ip, result.cachePayload)
  remember(result.value)
  return result.value
}

/** Test hook: forget the in-memory layer. */
export function clearIpMemoryCache() {
  memCache.clear()
}
