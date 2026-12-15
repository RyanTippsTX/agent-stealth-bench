import { describe, expect, it } from 'vitest'
import { BENCHMARK_ONLY_SIGNALS, analyzeLive, liveEvents, type LiveObservation } from './live'
import { SIGNALS } from './index'
import type { BehaviorData, FingerprintData, ServerRequestData } from '../probe-types'

const CHROME_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'

function request(overrides: Partial<ServerRequestData> = {}, headers: Record<string, string> = {}): ServerRequestData {
  const h = {
    'user-agent': CHROME_UA,
    accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'accept-language': 'en-US,en;q=0.9',
    'accept-encoding': 'gzip, deflate, br, zstd',
    'upgrade-insecure-requests': '1',
    'sec-fetch-mode': 'navigate',
    'sec-fetch-dest': 'document',
    'sec-fetch-site': 'none',
    'sec-fetch-user': '?1',
    'sec-ch-ua': '"Google Chrome";v="143", "Chromium";v="143", "Not A(Brand";v="24"',
    'sec-ch-ua-platform': '"macOS"',
    'sec-ch-ua-mobile': '?0',
    ...headers,
  }
  return {
    path: '/signals',
    method: 'GET',
    headers: h,
    headerOrder: Object.keys(h),
    ip: '203.0.113.7',
    geo: {},
    tls: {},
    ipIntel: { ok: true, provider: 'test', isDatacenter: false, company: 'Home ISP', timezone: 'America/Chicago', countryCode: 'US' },
    source: 'page',
    ...overrides,
  }
}

function fingerprint(overrides: Partial<FingerprintData> = {}): FingerprintData {
  return {
    ua: CHROME_UA,
    uaData: { brands: [{ brand: 'Google Chrome', version: '143' }], mobile: false, platform: 'macOS' },
    platform: 'MacIntel',
    vendor: 'Google Inc.',
    language: 'en-US',
    languages: ['en-US', 'en'],
    webdriver: false,
    webdriverDescriptor: 'prototype-native',
    pluginsLength: 5,
    mimeTypesLength: 2,
    pdfViewerEnabled: true,
    hasWindowChrome: true,
    chromeKeys: ['loadTimes', 'csi', 'app'],
    notificationPermission: 'default',
    permissionsNotifications: 'prompt',
    webgl: { unmaskedVendor: 'Google Inc. (Apple)', unmaskedRenderer: 'ANGLE (Apple, Apple M2, OpenGL 4.1)' },
    screen: { width: 1512, height: 982, availWidth: 1512, availHeight: 944, colorDepth: 30 },
    window: { innerWidth: 1280, innerHeight: 800, outerWidth: 1280, outerHeight: 900, screenX: 0, screenY: 25 },
    devicePixelRatio: 2,
    hardwareConcurrency: 10,
    deviceMemory: 8,
    timezone: 'America/Chicago',
    timezoneOffset: 360,
    maxTouchPoints: 0,
    pointerFine: true,
    pointerCoarse: false,
    hover: true,
    automationGlobals: [],
    cdpStackTrap: false,
    nativeTamper: [],
    iframe: { webdriver: false, ua: CHROME_UA, hasWindowChrome: true },
    worker: { ua: CHROME_UA, hardwareConcurrency: 10, languages: ['en-US', 'en'], platform: 'MacIntel' },
    canvasHash: 'abc',
    audioHash: 'def',
    webglHash: 'ghi',
    fonts: ['Arial', 'Helvetica', 'Menlo'],
    fontsProbed: 20,
    cookieEnabled: true,
    doNotTrack: null,
    connection: null,
    historyLength: 1,
    visibilityAtLoad: 'visible',
    hasFocusAtLoad: true,
    errors: [],
    durationMs: 120,
    ...overrides,
  }
}

function behavior(overrides: Partial<BehaviorData> = {}): BehaviorData {
  return {
    elapsedMs: 5000,
    final: false,
    mouse: { moves: 0, untrustedMoves: 0, points: [] },
    clicks: [],
    keys: [],
    inputs: [],
    pastes: 0,
    scroll: { events: 0, wheel: 0, touchMoves: 0, keyScrolls: 0, maxY: 0, docHeight: 3000, bigJumps: 0, samples: [] },
    focus: { focus: 0, blur: 0, visibility: [] },
    untrusted: {},
    pointerTypes: {},
    firstInteractionAt: null,
    footerSeenAt: null,
    submitAt: null,
    ...overrides,
  }
}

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
    expect(a.risk.score).toBeGreaterThanOrEqual(60)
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
    expect(a.signals.find((s) => s.id === 'task_completed')?.status).toBe('na')
    expect(BENCHMARK_ONLY_SIGNALS.has('task_completed')).toBe(true)
  })
})

describe('liveEvents', () => {
  it('emits the event kinds the run context builder reads', () => {
    const kinds = liveEvents({ page: request(), jsRan: true, beacon: request(), pixels: ['img'], fingerprint: fingerprint(), behavior: behavior() }).map((e) => e.kind)
    expect(kinds).toEqual(['server_request', 'pixel', 'js_beacon', 'fingerprint', 'behavior'])
    expect(liveEvents(empty)).toEqual([])
  })
})
