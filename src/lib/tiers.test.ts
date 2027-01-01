import { describe, expect, it } from 'vitest'
import { behavior, fingerprint, request } from './signals/test-fixtures'
import { TIER_META, classifyObserved } from './tiers'

const pageOnly = { page: request(), jsBeacon: null, fingerprint: null }
const scripted = { ...pageOnly, jsBeacon: {} }

describe('client observations', () => {
  it('waits for a page request', () => {
    expect(classifyObserved({ ...scripted, page: null })).toBeNull()
  })

  it('does not infer a fetcher or script from an absent JavaScript reading or missing User-Agent', () => {
    for (const page of [request(), request({}, { 'user-agent': '' }), request({}, { 'user-agent': 'CustomReader/1.0' })]) {
      expect(classifyObserved({ ...pageOnly, page })).toMatchObject({ tier: 'request_only', js: false })
    }
    expect(TIER_META.request_only.label).toBe('No JavaScript reading')
  })

  it('distinguishes client-supplied names from browser reports', () => {
    const curl = request({}, { 'user-agent': 'curl/8.7.1' })
    const agent = request({}, { 'user-agent': 'Mozilla/5.0 (compatible; ChatGPT-User/1.0)' })
    expect(classifyObserved({ ...pageOnly, page: curl })?.tier).toBe('script')
    expect(classifyObserved({ ...pageOnly, page: agent })?.tier).toBe('fetcher')
    expect(classifyObserved({ ...scripted, page: agent })).toMatchObject({ tier: 'own_browser', js: true })
    for (const tier of ['script', 'fetcher'] as const) expect(TIER_META[tier].label).toContain('User-Agent')
  })

  it('recognizes a page report even when only a behavior snapshot or WebRTC reading arrived', () => {
    expect(classifyObserved({ ...pageOnly, behavior: behavior() })).toMatchObject({ tier: 'own_browser', js: true })
    const webrtc = { supported: true, srflx: [], candidates: { host: 0, srflx: 0, relay: 0, other: 0 }, ended: 'timeout' as const, ms: 3000 }
    expect(classifyObserved({ ...pageOnly, webrtc })).toMatchObject({ tier: 'own_browser', js: true })
  })

  it('keeps VPN, proxy and Tor observations separate from datacenter classification', () => {
    for (const field of ['isVpn', 'isProxy', 'isTor']) {
      const page = request({ ipIntel: { ok: true, provider: 'test', isDatacenter: false, [field]: true } })
      expect(classifyObserved({ ...scripted, page }), field).toMatchObject({ tier: 'own_browser', datacenter: false })
    }
    for (const ipIntel of [null, { ok: false, provider: 'test', isDatacenter: true }, { ok: true, provider: 'test', isVpn: true }]) {
      expect(classifyObserved({ ...scripted, page: request({ ipIntel }) })).toMatchObject({ tier: 'own_browser', datacenter: null })
    }
  })

  it('describes the IP classification without claiming to locate the browser', () => {
    const page = request({ ipIntel: { ok: true, provider: 'test', isDatacenter: true } })
    expect(classifyObserved({ ...scripted, page })).toMatchObject({ tier: 'cloud_browser', datacenter: true })
    expect(TIER_META.cloud_browser.label).toBe('JavaScript · datacenter IP')
    const withMarker = classifyObserved({ ...scripted, page, fingerprint: fingerprint({ webdriver: true }) })
    expect(withMarker).toMatchObject({ tier: 'automated_browser', datacenter: true, automation: true })
  })

  it('describes explicit headless markers in either header', () => {
    for (const field of ['user-agent', 'sec-ch-ua']) {
      const page = request({}, { [field]: 'HeadlessChrome/145.0' })
      expect(classifyObserved({ ...scripted, page }), field).toMatchObject({ tier: 'automated_browser', automation: true })
    }
  })
})
