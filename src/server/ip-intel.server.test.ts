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
  location: { country: 'United States', city: 'Boston', timezone: 'America/New_York' },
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
  vi.unstubAllGlobals()
  warn.mockRestore()
})

describe('lookupIp with the Supabase 7-day cache', () => {
  it('cache hit returns parsed IP info without calling the external API', async () => {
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

  it('cache miss calls ip-api.com and upserts the raw JSON payload', async () => {
    fetchMock.mockResolvedValueOnce(json(IP_API_RAW))
    const intel = await lookupIp(IP)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][0])).toContain(`ip-api.com/json/${IP}`)
    expect(upserts()).toEqual([{ name: 'upsert_ip_reputation_cache', args: { p_ip: IP, p_payload: IP_API_RAW } }])
    expect(intel).toMatchObject({ ok: true, provider: 'ip-api.com', isDatacenter: true })
    // The cached payload reads back to exactly what the live lookup returned.
    expect(parseCachedPayload(IP_API_RAW)).toEqual(intel)
  })

  it('falls back to ipapi.is and caches it as a tagged payload that reads back identically', async () => {
    fetchMock.mockResolvedValueOnce(json({ status: 'fail', message: 'quota' })).mockResolvedValueOnce(json(IPAPI_IS_RAW))
    const intel = await lookupIp(IP)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const payload = upserts()[0]?.args.p_payload
    expect(payload).toEqual({ source: 'ipapi.is', raw: IPAPI_IS_RAW })
    expect(parseCachedPayload(payload)).toEqual(intel)
  })

  it('does not write to the cache when the external lookups fail', async () => {
    fetchMock.mockResolvedValueOnce(json({ status: 'fail', message: 'reserved range' })).mockResolvedValueOnce(json({}, 503))
    const intel = await lookupIp(IP)
    expect(intel).toMatchObject({ ok: false })
    expect(intel?.error).toContain('reserved range')
    expect(upserts()).toHaveLength(0)
  })

  it('falls back to the live lookup when the cache RPC errors', async () => {
    rpcImpl = async (name) =>
      name === 'get_ip_reputation_cache' ? { data: null, error: { message: 'permission denied' } } : { data: true, error: null }
    fetchMock.mockResolvedValueOnce(json(IP_API_RAW))
    const intel = await lookupIp(IP)
    expect(intel).toMatchObject({ ok: true, provider: 'ip-api.com' })
    expect(warn).toHaveBeenCalledWith('ip_reputation_cache read failed:', 'permission denied')
  })

  it('falls back to the live lookup when the cache RPC throws, and a failed write does not break it', async () => {
    rpcImpl = async () => {
      throw new Error('network down')
    }
    fetchMock.mockResolvedValueOnce(json(IP_API_RAW))
    const intel = await lookupIp(IP)
    expect(intel).toMatchObject({ ok: true, provider: 'ip-api.com' })
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it('treats an unrecognised cached payload as a miss', async () => {
    rpcImpl = async (name) => ({ data: name === 'get_ip_reputation_cache' ? { foo: 1 } : true, error: null })
    fetchMock.mockResolvedValueOnce(json(IP_API_RAW))
    expect(await lookupIp(IP)).toMatchObject({ ok: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('skips private IPs entirely', async () => {
    expect(await lookupIp('10.0.0.1')).toBeNull()
    expect(rpcCalls).toHaveLength(0)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
