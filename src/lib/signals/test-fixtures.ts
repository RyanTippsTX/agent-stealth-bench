/** Shared fixtures for the signal tests: an ordinary person's Chrome on a Mac, and nothing it does wrong. */
import type { BehaviorData, FingerprintData, ServerRequestData } from '../probe-types'

/** Chrome's JA4 as this app's Vercel deployment reported it (Chrome 159, December 2026). */
export const CHROME_JA4 = 't13d1517h2_8daaf6152771_cb7bf5808d99'

export const CHROME_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'

export function request(overrides: Partial<ServerRequestData> = {}, headers: Record<string, string> = {}): ServerRequestData {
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
    tls: { ja4: CHROME_JA4 },
    ipIntel: { ok: true, provider: 'test', isDatacenter: false, company: 'Home ISP', timezone: 'America/Chicago', countryCode: 'US' },
    source: 'page',
    ...overrides,
  }
}

export function fingerprint(overrides: Partial<FingerprintData> = {}): FingerprintData {
  return {
    ua: CHROME_UA,
    uaData: { brands: [{ brand: 'Google Chrome', version: '143' }, { brand: 'Chromium', version: '143' }, { brand: 'Not A(Brand', version: '24' }], mobile: false, platform: 'macOS' },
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
    cdp: { prepareStackTrace: 0, nameReads: 1 },
    nativeTamper: [],
    iframe: { webdriver: false, ua: CHROME_UA, hasWindowChrome: true },
    worker: { ua: CHROME_UA, hardwareConcurrency: 10, languages: ['en-US', 'en'], platform: 'MacIntel', timezone: 'America/Chicago' },
    engine: { evalLength: 33, errorLineNumber: false, errorLine: false, stackTraceLimit: true },
    codecs: { h264: 'probably', aac: 'probably' },
    mediaDevices: { audioinput: 1, audiooutput: 1, videoinput: 1 },
    nav: { nextHopProtocol: 'h2', transferSize: 41200, type: 'navigate' },
    https: true,
    // 15 January: Chicago is on standard time, UTC-6, matching timezoneOffset below
    collectedAt: Date.UTC(2026, 0, 15, 18),
    gpuMath: 'gpu0gpu0gpu0gpu0',
    canvasHash: 'abc',
    audioHash: 'def',
    webglHash: 'ghi',
    fonts: ['Arial', 'Helvetica Neue', 'Menlo'],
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

/** The first system voices Chrome 159 listed on a Mac, 1.5 s after the page loaded (measured, December 2026). */
export const MAC_VOICES = ['Samantha', 'Albert', 'Alice', 'Alva', 'Amélie', 'Amira', 'Anna', 'Bad News', 'Bahh', 'Bells', 'Boing', 'Bubbles']

export function behavior(overrides: Partial<BehaviorData> = {}): BehaviorData {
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
    presses: [],
    keyHolds: [],
    agentUi: [],
    voices: { total: 180, local: 180, names: MAC_VOICES, changedAt: 1506 },
    ...overrides,
  }
}
