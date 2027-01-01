/**
 * IP reputation lookup for the run page and the two public demos.
 *
 * A server instance reuses results in memory for six hours. Postgres returns a cached provider
 * response for seven days after it was written. Neither freshness check deletes older entries.
 *
 * The Supabase layer stores the provider's raw JSON, not our parsed IpIntel, so a parser change
 * applies to cached rows too:
 *   - ip-api.com: legacy cache rows only (the free service requires plaintext HTTP).
 *   - ipapi.is: tagged as `{ source: 'ipapi.is', raw }`.
 * Failed lookups are never written. Any cache read/write problem logs a warning and falls back to
 * the live lookup, so the pages never break because of the cache.
 */
import type postgres from 'postgres'
import { getSql, withTimeout } from './sql.server'
import type { IpIntel } from '~/lib/probe-types'
import { isPublicIp, parseIp } from '~/lib/ip'

export function isPrivateIp(ip: string) {
  return !isPublicIp(ip)
}

const memCache = new Map<string, { at: number; value: IpIntel }>()
const MEM_TTL_MS = 6 * 60 * 60 * 1000
const CACHE_RPC_TIMEOUT_MS = 1500

const HOSTING_RE =
  /amazon|\baws\b|google|microsoft|azure|digitalocean|hetzner|ovh|linode|akamai|cloudflare|oracle|alibaba|tencent|vultr|choopa|scaleway|leaseweb|contabo|m247|datacamp|hostinger|fly\.io|render|vercel|netlify|fastly|zscaler|cdn77|kamatera|hostwinds|ionos|godaddy|colocrossing|psychz|quadranet|serverius|hivelocity|equinix|rackspace|ubiquity|packet|latitude|gcore|g-core|hosting|datacenter|data center|server|cloud|vps|compute|\bcolo\b/i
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
    vpnInferred: true,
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
  const residentialHost = /google fiber/i.test(label) || /\b(res|dsl|cable|fios|dhcp|dyn|pool|broadband|ftth|home)\b|comcast|spectrum|verizon|att\.net|cox\.net/i.test(j.hostname ?? '')
  return {
    ok: true,
    provider: IPAPI_IS_TAG,
    hostingInferred: typeof j.is_datacenter !== 'boolean',
    vpnInferred: typeof j.is_vpn !== 'boolean',
    isDatacenter: typeof j.is_datacenter === 'boolean' ? j.is_datacenter : !residentialHost && HOSTING_RE.test(label),
    isVpn: typeof j.is_vpn === 'boolean' ? j.is_vpn : VPN_RE.test(label),
    isProxy: typeof j.is_proxy === 'boolean' ? j.is_proxy : undefined,
    isTor: typeof j.is_tor === 'boolean' ? j.is_tor : undefined,
    isAbuser: typeof j.is_abuser === 'boolean' ? j.is_abuser : undefined,
    asn: typeof j.asn === 'object' ? j.asn?.asn : asnNum(asnStr),
    asnOrg: asnStr,
    company: typeof j.company === 'string' ? j.company : j.company?.name,
    country: j.country ?? j.location?.country,
    countryCode: j.country_code ?? j.location?.country_code,
    city: j.city ?? j.location?.city,
    timezone: j.timezone ?? j.location?.timezone,
  }
}

/** Turn a cached Supabase payload back into IpIntel; null for a shape we don't recognise. */
export function parseCachedPayload(payload: unknown): IpIntel | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null
  const p = payload as Record<string, any>
  if (p.source === IPAPI_IS_TAG && typeof p.raw?.ip === 'string' && !p.raw.error) return parseIpapiIs(p.raw)
  if (p.status === 'success') return parseIpApiCom(p)
  return null
}

async function fromIpapiIs(ip: string): Promise<ProviderResult> {
  // Do not forward the address to a redirect target, even when the first hop used HTTPS.
  const res = await fetch(`https://api.ipapi.is/?q=${encodeURIComponent(ip)}`, { redirect: 'error', signal: AbortSignal.timeout(2500) })
  if (!res.ok) throw new Error(`ipapi.is HTTP ${res.status}`)
  const j: any = await res.json()
  if (j?.error) throw new Error(String(j.error).slice(0, 120))
  // A provider may return the caller's address if it does not recognise the query. Do not
  // save that response under the visitor's IP. IPv6 can have several equivalent spellings.
  const requested = parseIp(ip)
  const returned = typeof j?.ip === 'string' ? parseIp(j.ip) : null
  if (!requested || !returned || requested.bits !== returned.bits || requested.value !== returned.value) throw new Error('ipapi.is: invalid response')
  return { value: parseIpapiIs(j), cachePayload: { source: IPAPI_IS_TAG, raw: j } }
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200)

async function readSupabaseCache(ip: string): Promise<IpIntel | null> {
  try {
    const [row] = await withTimeout(getSql()`select public.get_ip_reputation_cache(${ip}) as payload`, CACHE_RPC_TIMEOUT_MS)
    const data = row?.payload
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
    const [row] = await withTimeout(
      getSql()`select public.upsert_ip_reputation_cache(${ip}, ${getSql().json(payload as postgres.JSONValue)}::jsonb) as ok`,
      CACHE_RPC_TIMEOUT_MS,
    )
    if (row?.ok !== true) console.warn('ip_reputation_cache write rejected (ip or payload out of bounds)')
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
    result = await fromIpapiIs(ip)
  } catch (e) {
    const value: IpIntel = { ok: false, provider: IPAPI_IS_TAG, error: errMsg(e) }
    // Throttle failures for one minute in memory only. There is no insecure fallback.
    remember(value, Date.now() - MEM_TTL_MS + 60_000)
    return value
  }
  await writeSupabaseCache(ip, result.cachePayload)
  remember(result.value)
  return result.value
}

/** Test hook: forget the in-memory layer. */
export function clearIpMemoryCache() {
  memCache.clear()
}
