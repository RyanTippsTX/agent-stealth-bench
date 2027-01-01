import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@tanstack/react-start/server', () => ({ getRequest: vi.fn() }))
vi.mock('./sql.server', () => ({ getSql: vi.fn() }))
vi.mock('./ip-intel.server', () => ({ lookupIp: vi.fn() }))
vi.mock('./agent-ranges.server', () => ({ agentNetworkFor: vi.fn() }))

import { lookupIp } from './ip-intel.server'
import { captureRequest, finishWebRtcReading, visitCookieName } from './ingest.server'

const token = 'a'.repeat(36)
const visit = '123456abcdef'
const ip = '203.0.113.50'
const request = () => new Request(`https://example.invalid/r/${token}?private-query`, {
  headers: {
    authorization: 'Bearer secret',
    cookie: `asb_user=secret; ${visitCookieName(token)}=${visit}`,
    referer: 'https://example.invalid/dashboard?secret',
    'x-api-key': 'secret',
    'x-auth-token': 'secret',
    'x-vercel-protection-bypass': 'secret',
    'x-forwarded-for': ip,
    'user-agent': 'test browser',
  },
})

beforeEach(() => {
  vi.clearAllMocks()
})

describe('request privacy', () => {
  it('redacts credentials and referring URLs while retaining the scoped task visit and measured headers', () => {
    const captured = captureRequest(request(), 'page', token)
    expect(JSON.stringify(captured)).not.toContain('secret')
    expect(captured).toMatchObject({ visitCookie: visit, path: '/r/:token', ip, headers: { 'user-agent': 'test browser', cookie: '[redacted]' } })
    expect(captureRequest(request(), 'page').visitCookie).toBeUndefined()
  })

  it('ignores private addresses and avoids another provider lookup when the page address is present', async () => {
    const reading = { srflx: ['192.168.1.7', 'fd01::123', ip, 'invalid'], _intel: { company: 'client-supplied' } }
    await finishWebRtcReading(request(), token, reading)
    expect(reading.srflx).toEqual([ip])
    expect(reading._intel).toBeUndefined()
    expect(lookupIp).not.toHaveBeenCalled()
  })

  it('looks up only the first different public address for a task reading', async () => {
    const reading = { srflx: ['10.1.1.1', '198.51.100.12', '198.51.100.13'] }
    vi.mocked(lookupIp).mockResolvedValueOnce({ ok: true, provider: 'example', asn: 64500 })
    await finishWebRtcReading(request(), token, reading)
    expect(lookupIp).toHaveBeenCalledExactlyOnceWith('198.51.100.12')
    expect(reading).toMatchObject({ _intel: { ip: '198.51.100.12', asn: 64500 }, _req: { ip, visitCookie: visit } })
  })
})
