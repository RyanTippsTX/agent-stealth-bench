import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The Postgres client is mocked: every `select public.<fn>(...)` is recorded as an RPC call and
// answered by rpcImpl. A result with `error` is thrown, the way the driver reports a failed query.
type RpcResult = { data: unknown; error: { message: string } | null }
const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = []
let rpcImpl: (name: string, args: Record<string, unknown>) => Promise<RpcResult>

vi.mock('./sql.server', () => ({
  getSql: () => Object.assign(async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const name = /public\.(\w+)\(/.exec(strings.join('?'))![1]
    const args = name === 'get_ip_reputation_cache' ? { p_ip: values[0] } : { p_ip: values[0], p_payload: values[1] }
    rpcCalls.push({ name, args })
    const r = await rpcImpl(name, args)
    if (r.error) throw new Error(r.error.message)
    return [name === 'get_ip_reputation_cache' ? { payload: r.data } : { ok: r.data }]
  }, { json: (v: unknown) => v }),
  withTimeout: <T,>(p: Promise<T>) => p,
}))

const { lookupIp, parseCachedPayload, clearIpMemoryCache } = await import('./ip-intel.server')

const IP = '203.0.113.7'
const IP_API_RAW = {
  status: 'success',
  country: 'United States',
  countryCode: 'US',
  city: 'Ashburn',
  timezone: 'America/New_York',
  isp: 'Amazon.com, Inc.',
  org: 'AWS EC2 (us-east-1)',
  as: 'AS14618 Amazon.com, Inc.',
  asname: 'AMAZON-AES',
  mobile: false,
  proxy: false,
  hosting: true,
}
const IPAPI_IS_RAW = {
  ip: IP,
  asn: { asn: 7922, org: 'Comcast Cable Communications, LLC' },
  company: { name: 'Comcast Cable Communications, LLC' },
  hostname: 'c-73-1-2-3.hsd1.ma.comcast.net',
  is_proxy: false,
  is_tor: false,
  location: { country: 'United States', country_code: 'US', city: 'Boston', timezone: 'America/New_York' },
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const upserts = () => rpcCalls.filter((c) => c.name === 'upsert_ip_reputation_cache')

let fetchMock: ReturnType<typeof vi.fn>
let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  clearIpMemoryCache()
  rpcCalls.length = 0
  rpcImpl = async (name) => ({ data: name === 'upsert_ip_reputation_cache' ? true : null, error: null })
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  warn.mockRestore()
})

describe('lookupIp with the Supabase 7-day cache', () => {
  it('reads legacy ip-api.com rows without contacting that provider', async () => {
    rpcImpl = async (name) => ({ data: name === 'get_ip_reputation_cache' ? IP_API_RAW : null, error: null })
    const intel = await lookupIp(IP)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(rpcCalls).toEqual([{ name: 'get_ip_reputation_cache', args: { p_ip: IP } }])
    expect(intel).toMatchObject({ ok: true, provider: 'ip-api.com', isDatacenter: true, asn: 14618, countryCode: 'US', city: 'Ashburn' })
  })

  it('cache hit on a tagged ipapi.is payload parses with the ipapi.is parser', async () => {
    rpcImpl = async () => ({ data: { source: 'ipapi.is', raw: IPAPI_IS_RAW }, error: null })
    const intel = await lookupIp(IP)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(intel).toMatchObject({ ok: true, isDatacenter: false, asn: 7922, city: 'Boston' })
    expect(intel?.provider).toMatch(/^ipapi\.is/)
  })

  it('queries only ipapi.is over HTTPS, refuses redirects and caches the tagged payload', async () => {
    fetchMock.mockResolvedValueOnce(json(IPAPI_IS_RAW))
    const intel = await lookupIp(IP)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(`https://api.ipapi.is/?q=${IP}`, expect.objectContaining({ redirect: 'error' }))
    const payload = { source: 'ipapi.is', raw: IPAPI_IS_RAW }
    expect(upserts()).toEqual([{ name: 'upsert_ip_reputation_cache', args: { p_ip: IP, p_payload: payload } }])
    expect(intel).toMatchObject({ ok: true, isDatacenter: false, asn: 7922, city: 'Boston', countryCode: 'US' })
    expect(parseCachedPayload(payload)).toEqual(intel)
  })

  it('keeps IPv6 addresses in one encoded query parameter and uses provider flags when available', async () => {
    const ip = '2001:db8::42'
    fetchMock.mockResolvedValueOnce(json({ ip: '2001:0db8:0:0:0:0:0:0042', is_datacenter: true, is_proxy: true, is_vpn: false }))
    expect(await lookupIp(ip)).toMatchObject({ ok: true, provider: 'ipapi.is', isDatacenter: true, isProxy: true, isVpn: false })
    expect(fetchMock).toHaveBeenCalledWith('https://api.ipapi.is/?q=2001%3Adb8%3A%3A42', expect.objectContaining({ redirect: 'error' }))
  })

  it('distinguishes flat network names from explicit provider classifications', async () => {
    const flat = { ip: IP, hostname: 'dns.google', asn: 'AS15169 Google LLC', company: 'Google LLC', country: 'United States', timezone: 'America/Los_Angeles' }
    fetchMock.mockResolvedValueOnce(json(flat))
    expect(await lookupIp(IP)).toMatchObject({ ok: true, hostingInferred: true, asn: 15169, isDatacenter: true, timezone: flat.timezone })
    const parse = (raw: object) => parseCachedPayload({ source: 'ipapi.is', raw })
    expect(parse({ ...flat, is_datacenter: false })).toMatchObject({ isDatacenter: false, hostingInferred: false })
    for (const company of ['Google Fiber Inc.', 'Colorado Telephone']) {
      expect(parse({ ip: IP, company })).toMatchObject({ isDatacenter: false, hostingInferred: true })
    }
  })

  it.each([
    ['a rate limit', json({}, 429)],
    ['a provider error', json({ error: 'reserved range' })],
    ['an empty payload', json({})],
    ['an invalid payload', json([])],
    ['a response for a different address', json({ ...IPAPI_IS_RAW, ip: '203.0.113.8' })],
    ['an insecure redirect', Response.redirect('http://example.invalid', 302)],
  ])('does not cache or fall back to another service on %s', async (_, response) => {
    fetchMock.mockResolvedValueOnce(response)
    expect(await lookupIp(IP)).toMatchObject({ ok: false, provider: 'ipapi.is' })
    expect(upserts()).toHaveLength(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe(`https://api.ipapi.is/?q=${IP}`)
  })

  it('throttles network failures in memory for a minute and retries only over HTTPS', async () => {
    vi.useFakeTimers()
    fetchMock.mockRejectedValueOnce(new Error('redirect rejected')).mockResolvedValueOnce(json(IPAPI_IS_RAW))
    expect(await lookupIp(IP)).toMatchObject({ ok: false, error: 'redirect rejected' })
    vi.advanceTimersByTime(59_999)
    expect(await lookupIp(IP)).toMatchObject({ ok: false })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(upserts()).toHaveLength(0)
    vi.advanceTimersByTime(1)
    expect(await lookupIp(IP)).toMatchObject({ ok: true })
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(Array(2).fill(`https://api.ipapi.is/?q=${IP}`))
    expect(upserts()).toHaveLength(1)
  })

  it('rechecks the database after six hours without extending the stored timestamp', async () => {
    vi.useFakeTimers()
    rpcImpl = async () => ({ data: { source: 'ipapi.is', raw: IPAPI_IS_RAW }, error: null })
    await lookupIp(IP)
    vi.advanceTimersByTime(6 * 60 * 60 * 1000 - 1)
    await lookupIp(IP)
    expect(rpcCalls).toHaveLength(1)
    vi.advanceTimersByTime(1)
    await lookupIp(IP)
    expect(rpcCalls.map((c) => c.name)).toEqual(['get_ip_reputation_cache', 'get_ip_reputation_cache'])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('falls back to the live lookup when the cache RPC errors', async () => {
    rpcImpl = async (name) =>
      name === 'get_ip_reputation_cache' ? { data: null, error: { message: 'permission denied' } } : { data: true, error: null }
    fetchMock.mockResolvedValueOnce(json(IPAPI_IS_RAW))
    const intel = await lookupIp(IP)
    expect(intel).toMatchObject({ ok: true, asn: 7922 })
    expect(warn).toHaveBeenCalledWith('ip_reputation_cache read failed:', 'permission denied')
  })

  it('falls back to the live lookup when the cache RPC throws, and a failed write does not break it', async () => {
    rpcImpl = async () => {
      throw new Error('network down')
    }
    fetchMock.mockResolvedValueOnce(json(IPAPI_IS_RAW))
    const intel = await lookupIp(IP)
    expect(intel).toMatchObject({ ok: true, asn: 7922 })
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it('treats an unrecognised cached payload as a miss', async () => {
    rpcImpl = async (name) => ({ data: name === 'get_ip_reputation_cache' ? { foo: 1 } : true, error: null })
    fetchMock.mockResolvedValueOnce(json(IPAPI_IS_RAW))
    expect(await lookupIp(IP)).toMatchObject({ ok: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each([null, '', 'not an IP', '10.0.0.1', '::ffff:10.0.0.1', '127.0.0.1', '192.168.0.123', '169.254.1.1', '100.64.0.7', '::1', 'FC01::1', 'fe90::1'])('skips non-public input %s entirely', async (ip) => {
    expect(await lookupIp(ip)).toBeNull()
    expect(rpcCalls).toHaveLength(0)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
