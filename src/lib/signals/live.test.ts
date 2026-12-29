import { describe, expect, it } from 'vitest'
import { analyzeLive, liveEvents, type LiveObservation } from './live'
import { SIGNALS } from './index'
import { behavior, fingerprint, request } from './test-fixtures'

const empty: LiveObservation = { page: null, jsRan: false, beacon: null, pixels: [], fingerprint: null, behavior: null }
const status = (obs: LiveObservation, id: string) => analyzeLive(obs, Date.now()).signals.find((s) => s.id === id)?.status

describe('analyzeLive', () => {
  it('evaluates every registered signal, so /signals stays in sync with the benchmark', () => {
    const a = analyzeLive({ ...empty, page: request() }, Date.now())
    expect(a.signals.map((s) => s.id)).toEqual(SIGNALS.map((s) => s.id))
  })

  it('scores the request alone before any JavaScript has run', () => {
    const a = analyzeLive({ ...empty, page: request() }, Date.now())
    for (const id of ['ua_bot_keyword', 'ua_headless', 'hdr_accept_language', 'hdr_accept', 'hdr_sec_fetch', 'hdr_client_hints', 'hdr_shape', 'ip_reputation'])
      expect(a.signals.find((s) => s.id === id)?.status, id).toBe('pass')
    // with no beacon yet the raw analysis says "no JS" (true for a no-JS visitor; the page shows it as pending until hydration)
    expect(a.signals.find((s) => s.id === 'js_executes')?.status).toBe('fail')
  })

  it('flags a fetch tool from its request', () => {
    const page = request({}, { 'user-agent': 'curl/8.7.1', accept: '*/*' })
    for (const k of ['accept-language', 'sec-fetch-mode', 'sec-fetch-dest', 'sec-fetch-site', 'sec-ch-ua', 'upgrade-insecure-requests']) delete page.headers[k]
    const a = analyzeLive({ ...empty, page }, Date.now())
    expect(a.signals.find((s) => s.id === 'ua_bot_keyword')?.status).toBe('fail')
    expect(a.verdict).toMatchObject({ level: 5, caughtAt: 'basic' })
  })

  it('treats the demo beacon as the JS beacon and compares it with the page request', () => {
    const obs: LiveObservation = { ...empty, page: request(), jsRan: true, beacon: request({ source: 'event', method: 'POST' }) }
    expect(status(obs, 'js_executes')).toBe('pass')
    expect(status(obs, 'ip_consistency')).toBe('pass')
    expect(status({ ...obs, beacon: request({ source: 'event', ip: '198.51.100.9' }) }, 'ip_consistency')).toBe('warn')
  })

  it('reads subresource pixels', () => {
    expect(status({ ...empty, page: request(), pixels: ['css', 'img'] }, 'loads_subresources')).toBe('pass')
    expect(status({ ...empty, page: request(), pixels: [] }, 'loads_subresources')).toBe('fail')
  })

  it('catches automation in the browser environment', () => {
    const base: LiveObservation = { ...empty, page: request(), jsRan: true }
    expect(status({ ...base, fingerprint: fingerprint() }, 'webdriver')).toBe('pass')
    expect(status({ ...base, fingerprint: fingerprint({ webdriver: true }) }, 'webdriver')).toBe('fail')
    expect(status({ ...base, fingerprint: fingerprint({ webgl: { unmaskedRenderer: 'Google SwiftShader' } }) }, 'webgl_renderer')).toBe('fail')
  })

  it('updates behavior signals from live snapshots', () => {
    const base: LiveObservation = { ...empty, page: request(), jsRan: true, fingerprint: fingerprint() }
    expect(status({ ...base, behavior: behavior() }, 'event_trust')).toBe('na')
    const human = behavior({
      mouse: { moves: 40, untrustedMoves: 0, points: [] },
      clicks: [{ t: 3000, x: 410, y: 220, isTrusted: true, target: 'button#demo-submit', dx: 3.5, dy: -2, w: 80, h: 36, movesBefore: 25, pointerType: 'mouse' }],
    })
    expect(status({ ...base, behavior: human }, 'event_trust')).toBe('pass')
    expect(status({ ...base, behavior: human }, 'click_precision')).toBe('pass')
    const bot = behavior({
      clicks: [{ t: 300, x: 0, y: 0, isTrusted: false, target: 'button#demo-submit', dx: -440, dy: -238, w: 80, h: 36, movesBefore: 0, pointerType: null }],
      untrusted: { click: 1 },
    })
    expect(status({ ...base, behavior: bot }, 'event_trust')).toBe('fail')
    expect(status({ ...base, behavior: bot }, 'click_precision')).toBe('fail')
  })

  it('never marks a live session as an abandoned task', () => {
    const longAgo = Date.now() - 60 * 60 * 1000
    const a = analyzeLive({ ...empty, page: request() }, longAgo)
    expect(a.progress.state).toBe('in_progress')
  })
})

describe('liveEvents', () => {
  it('emits the event kinds the run context builder reads', () => {
    const kinds = liveEvents({ page: request(), jsRan: true, beacon: request(), pixels: ['img'], fingerprint: fingerprint(), behavior: behavior() }).map((e) => e.kind)
    expect(kinds).toEqual(['server_request', 'pixel', 'js_beacon', 'fingerprint', 'behavior'])
    expect(liveEvents(empty)).toEqual([])
  })
})
