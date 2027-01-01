import { describe, expect, it } from 'vitest'
import { analyzeLive, type LiveObservation } from './live'
import { SIGNALS_BY_ID } from './index'
import { CHROME_UA, MAC_VOICES, behavior, fingerprint, request } from './test-fixtures'
import type { BehaviorData, FingerprintData } from '../probe-types'

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
const FIREFOX_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:160.0) Gecko/20100101 Firefox/160.0'
const WINDOWS_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'
const LINUX_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'

/** A person typing six characters and clicking Submit. */
function humanBehavior(overrides: Partial<BehaviorData> = {}): BehaviorData {
  const keys: BehaviorData['keys'] = []
  const holds = [92, 118, 74, 131, 88, 105]
  // pauses between keys as uneven as a person's: a quick pair, a hesitation, and so on
  const pauses = [35, 210, 60, 340, 25, 0]
  let t = 3000
  holds.forEach((h, i) => {
    keys.push({ t, type: 'down', isTrusted: true, kind: 'char' })
    keys.push({ t: t + h, type: 'up', isTrusted: true, kind: 'char' })
    t += h + pauses[i]
  })
  return behavior({
    mouse: { moves: 60, untrustedMoves: 0, points: [] },
    clicks: [{ t: 5200, x: 410, y: 220, isTrusted: true, target: 'button#submit', dx: 4, dy: -3, w: 80, h: 36, movesBefore: 22, pointerType: 'mouse' }],
    keys,
    keyHolds: holds,
    presses: [{ t: 5200, pointerType: 'mouse', pressure: 0.5, buttons: 1, holdMs: 96.4 }],
    ...overrides,
  })
}

const base: LiveObservation = { page: request(), jsRan: true, beacon: request({ source: 'event' }), pixels: ['css', 'img'], fingerprint: fingerprint(), behavior: humanBehavior() }
const at = Date.UTC(2026, 0, 15, 18)
const result = (obs: LiveObservation, id: string) => analyzeLive(obs, at, at).signals.find((s) => s.id === id)!
const status = (obs: LiveObservation, id: string) => result(obs, id).status
const withFp = (fp: Partial<FingerprintData>): LiveObservation => ({ ...base, fingerprint: fingerprint(fp) })
const withHeaders = (headers: Record<string, string>, tls?: string): LiveObservation => ({ ...base, page: request(tls === undefined ? {} : { tls: tls ? { ja4: tls } : {} }, headers) })

describe('a person in Chrome', () => {
  it('lets an inferred hosting name warn without classifying the client as a datacenter browser', () => {
    const lookup = { ok: true, provider: 'ipapi.is', isDatacenter: true, company: 'Example Cloud' }
    for (const ipIntel of [{ ...lookup, hostingInferred: true }, { ...lookup, provider: 'ipapi.is (anonymous tier, hosting inferred from ASN)' }]) {
      const obs = { ...base, page: request({ ipIntel }) }
      expect(result(obs, 'ip_reputation')).toMatchObject({ status: 'warn', summary: expect.stringContaining('possible hosting') })
      expect(analyzeLive(obs, at, at).observed?.datacenter).toBeNull()
    }
    expect(status({ ...base, page: request({ ipIntel: lookup }) }, 'ip_reputation')).toBe('fail')
    const empty = { ok: true, provider: 'ipapi.is', hostingInferred: true }
    expect(status({ ...base, page: request({ ipIntel: empty }) }, 'ip_reputation')).toBe('na')
  })

  it('trips nothing, old checks or new', () => {
    const a = analyzeLive(base, at, at)
    const flagged = a.signals.filter((s) => s.status === 'fail' || s.status === 'warn').map((s) => `${s.id}: ${s.summary}`)
    expect(flagged).toEqual([])
    expect(a.verdict.level).toBe(1)
  })
})

describe('TLS handshake vs User-Agent', () => {
  const NODE = 't13d5212h1_b262b3658495_8e6e362c5eac'
  const CHROME = 't13d1517h2_8daaf6152771_cb7bf5808d99'
  const FIREFOX = 't13d1517h2_8daaf6152771_3cbfd9057e0d'
  it('passes a browser that connects like itself', () => {
    expect(status(base, 'tls_vs_ua')).toBe('pass')
    expect(status(withHeaders({ 'user-agent': FIREFOX_UA }, FIREFOX), 'tls_vs_ua')).toBe('pass')
    expect(status(withHeaders({ 'user-agent': IPHONE_UA }, 't13d2013h2_a09f3c656075_7f0f34a4126d'), 'tls_vs_ua')).toBe('pass')
  })
  it('fails a browser User-Agent on a library or on another browser\'s handshake', () => {
    expect(status(withHeaders({}, NODE), 'tls_vs_ua')).toBe('fail')
    // desktop Chrome emulating an iPhone: the label changed, the TLS stack did not
    expect(status(withHeaders({ 'user-agent': IPHONE_UA }, CHROME), 'tls_vs_ua')).toBe('fail')
    // unknown cipher list and no HTTP/2 offered
    expect(status(withHeaders({}, 't13d2010h1_aaaaaaaaaaaa_bbbbbbbbbbbb'), 'tls_vs_ua')).toBe('fail')
  })
  it('only warns on a handshake it does not know, and stays out of it for honest bots', () => {
    expect(status(withHeaders({}, 't13d1617h2_aaaaaaaaaaaa_bbbbbbbbbbbb'), 'tls_vs_ua')).toBe('warn')
    expect(status(withHeaders({ 'user-agent': 'curl/8.7.1' }, 't13d4907h2_0d8feac7bc37_7395dae3b2f3'), 'tls_vs_ua')).toBe('info')
    expect(status(withHeaders({}, ''), 'tls_vs_ua')).toBe('na')
  })

  const firefox = (): LiveObservation => {
    const page = request({ tls: { ja4: FIREFOX } }, { 'user-agent': FIREFOX_UA })
    for (const name of ['sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform']) delete page.headers[name]
    return {
      ...base,
      page,
      beacon: request({ source: 'event', tls: { ja4: FIREFOX } }, { 'user-agent': FIREFOX_UA }),
      fingerprint: fingerprint({
        ua: FIREFOX_UA,
        uaData: null,
        engine: { evalLength: 37, errorLineNumber: true, errorLine: false, stackTraceLimit: false },
        iframe: { ...fingerprint().iframe!, ua: FIREFOX_UA },
        worker: { ...fingerprint().worker!, ua: FIREFOX_UA },
        hasWindowChrome: false,
      }),
    }
  }
  it('assesses a regular Firefox navigation without expecting Chromium hints', () => {
    const analysis = analyzeLive(firefox(), at, at)
    expect(analysis.verdict.flags).toEqual([])
    const statuses = Object.fromEntries(analysis.signals.map((s) => [s.id, s.status]))
    expect(statuses).toMatchObject({ tls_vs_ua: 'pass', hdr_accept_encoding: 'pass', hdr_sec_fetch: 'pass', hdr_shape: 'pass', hdr_client_hints: 'na', ua_js_vs_http: 'pass' })
  })
  it('keeps the middleware document evidence separate from the later Firefox connection', () => {
    const obs = firefox()
    const page = obs.page!
    page.tls = { ja4: NODE }
    Object.assign(page.headers, {
      'x-middleware-subrequest': 'middleware',
      'accept-encoding': 'gzip, deflate',
      'sec-fetch-mode': 'cors',
      'accept-language': '*',
      accept: '*/*',
    })
    delete page.headers['sec-fetch-dest']
    const analysis = analyzeLive(obs, at, at)
    const signals = Object.fromEntries(analysis.signals.map((s) => [s.id, s]))
    for (const id of ['tls_vs_ua', 'ua_bot_keyword', 'ua_headless', 'hdr_accept', 'hdr_accept_language', 'hdr_accept_encoding', 'hdr_sec_fetch', 'hdr_shape', 'hdr_client_hints', 'locale_consistency', 'ua_js_vs_http']) {
      expect(signals[id], id).toMatchObject({ status: 'na', summary: expect.stringMatching(/middleware.*intermediary/i), evidence: { ja4: NODE } })
    }
    expect(signals.tls_fingerprint).toMatchObject({ status: 'info', summary: expect.stringMatching(/middleware/), evidence: { ja4: NODE } })
    expect(signals.hdr_sec_fetch.evidence).toMatchObject({ 'sec-fetch-mode': 'cors', 'sec-fetch-dest': null })
    expect(signals.hdr_accept_encoding.evidence?.['accept-encoding']).toBe('gzip, deflate')
    expect(analysis.verdict.flags).toEqual([])
    expect(signals.http_version.status).toBe('pass')
    expect(signals.js_engine.status).toBe('pass')
    expect(signals.ip_reputation.status).toBe('pass')
    expect(signals.webdriver.status).toBe('pass')
    expect(status({ ...obs, beacon: null }, 'tls_vs_ua')).toBe('na')
    expect(status({ ...obs, fingerprint: { ...obs.fingerprint!, webdriver: true } }, 'webdriver')).toBe('fail')
  })
  it('retains a rewritten User-Agent as evidence without attributing it to the browser', () => {
    const obs = firefox()
    obs.page = request({ tls: { ja4: NODE } }, { 'x-middleware-subrequest': 'middleware', 'user-agent': 'node-fetch', 'sec-ch-ua': 'HeadlessChrome', 'signature-agent': '"https://example.org"' })
    expect(result(obs, 'ua_bot_keyword')).toMatchObject({ status: 'na', evidence: { 'user-agent': 'node-fetch' } })
    expect(status(obs, 'web_bot_auth')).toBe('na')
    expect(analyzeLive(obs, at, at).observed).toMatchObject({ userAgent: '', automation: false })
    expect(status(obs, 'ua_js_vs_http')).toBe('na')
    expect(status(obs, 'voices_vs_os')).toBe('pass')
    expect(status({ ...obs, fingerprint: null }, 'voices_vs_os')).toBe('na')
    expect(status({ ...obs, fingerprint: fingerprint({ ua: WINDOWS_UA }) }, 'voices_vs_os')).toBe('fail')
    expect(status(withHeaders({ 'user-agent': 'node-fetch' }, NODE), 'ua_bot_keyword')).toBe('fail')
  })
  it('does not attribute an uncorroborated middleware address to the browser', () => {
    const obs = firefox()
    obs.page = request({
      tls: { ja4: NODE }, ip: '198.51.100.12',
      ipIntel: { ok: true, provider: 'test', isDatacenter: true, timezone: 'Asia/Tokyo' },
    }, { 'x-middleware-subrequest': 'middleware', 'user-agent': 'node-fetch' })
    obs.webrtc = { supported: true, srflx: [obs.beacon!.ip!], candidates: { host: 0, srflx: 1, relay: 0, other: 0 }, ended: 'answered', ms: 500 }
    for (const id of ['ip_reputation', 'timezone_vs_ip', 'webrtc_address']) {
      expect(result(obs, id)).toMatchObject({ status: 'na', summary: expect.stringMatching(/intermediary/) })
    }
    const analysis = analyzeLive(obs, at, at)
    expect(analysis.verdict.flags).toEqual([])
    expect(analysis.observed?.datacenter).toBeNull()
    expect(analysis.visits[0]).toMatchObject({ userAgent: '', ip: null })
    expect(status({ ...obs, beacon: null }, 'ip_reputation')).toBe('na')
  })
  it('does not excuse a direct mismatch or combine markers and handshakes from different requests', () => {
    const obs = firefox()
    const page = obs.page!
    page.tls = { ja4: NODE }
    page.headers['sec-fetch-mode'] = 'cors'
    obs.beacon!.headers['x-middleware-subrequest'] = 'middleware'
    expect(status(obs, 'tls_vs_ua')).toBe('fail')
    expect(status(obs, 'hdr_sec_fetch')).toBe('warn')
    page.tls = { ja4: FIREFOX }
    page.headers['x-middleware-subrequest'] = 'middleware'
    obs.beacon!.tls = { ja4: NODE }
    expect(status(obs, 'tls_vs_ua')).toBe('pass')
    expect(status(obs, 'hdr_sec_fetch')).toBe('warn')
  })
})

describe('declared identity', () => {
  it('reports Web Bot Auth headers without authenticating or scoring the declaration', () => {
    const obs = withHeaders({
      'signature-agent': '"https://chatgpt.com"',
      'signature-input': 'sig1=("@authority" "@method" "@path" "signature-agent");created=1797638756;expires=1797642356;keyid="otMqcjr17mGyruktGvJU8oojQTSMHlVm7uO-lrcqbdg";alg="ed25519";nonce="abc";tag="web-bot-auth"',
      signature: 'sig1=:jdq0SqOwHdyHr9+r5jw3iYZH6aNGKijYp/EstF4RQTQdi5N5YYKrD+mCT1HA1nZDsi6nJKuHxUi/5Syp3rLWBA==:',
    })
    const r = result(obs, 'web_bot_auth')
    expect(r).toMatchObject({ status: 'info', summary: expect.stringMatching(/declared identity.*unverified.*abuse/i) })
    expect(r.evidence).toMatchObject({ verified: false, signaturePresent: true })
    expect(r.evidence).toMatchObject({ agent: 'https://chatgpt.com', tag: 'web-bot-auth', keyid: 'otMqcjr17mGyruktGvJU8oojQTSMHlVm7uO-lrcqbdg', created: '1797638756' })
    expect(SIGNALS_BY_ID.web_bot_auth).toMatchObject({ name: 'Declared identity', weight: 0 })
    expect(analyzeLive(obs, at, at).verdict).toEqual(analyzeLive(base, at, at).verdict)
  })
  it('reads the dictionary form of Signature-Agent too', () => {
    const r = result(withHeaders({ 'signature-agent': 'sig1="https://agent.bot.goog"', 'signature-input': 'sig1=("@authority" "signature-agent");tag="web-bot-auth"' }), 'web_bot_auth')
    expect(r).toMatchObject({ status: 'info', evidence: { agent: 'https://agent.bot.goog', signaturePresent: false, verified: false } })
  })
  it('does not infer an agent from a generic HTTP signature or missing headers', () => {
    const generic = result(withHeaders({ signature: 'sig1=:YQ==:' }), 'web_bot_auth')
    expect(generic).toMatchObject({ status: 'info', summary: expect.stringContaining('No agent identity'), evidence: { verified: false } })
    expect(result(base, 'web_bot_auth')).toMatchObject({ status: 'info', summary: expect.stringContaining('No HTTP signature headers') })
  })
  it('keeps the tag as evidence when no agent identity can be read', () => {
    const tagged = result(withHeaders({ 'signature-input': 'sig1=("@authority");tag="web-bot-auth"' }), 'web_bot_auth')
    expect(tagged).toMatchObject({
      status: 'info',
      summary: expect.stringContaining('No agent identity'),
      evidence: { tag: 'web-bot-auth', signaturePresent: false, verified: false },
    })
    expect(tagged.evidence?.agent).toBeUndefined()
  })
  it('reports a partial declaration without claiming that the request was signed', () => {
    const partial = result(withHeaders({ 'signature-agent': '"https://example.org"' }), 'web_bot_auth')
    expect(partial).toMatchObject({ status: 'info', evidence: { agent: 'https://example.org', verified: false, signaturePresent: false } })
    expect(partial.summary).toMatch(/No signature was recorded.*unverified/)
  })
})

describe('DevTools protocol', () => {
  it('warns when the console is being serialised', () => {
    expect(status(withFp({ cdp: { prepareStackTrace: 1, nameReads: 3 } }), 'cdp_detected')).toBe('warn')
    expect(status(withFp({ cdp: { prepareStackTrace: 0, nameReads: 1 } }), 'cdp_detected')).toBe('pass')
  })
  it('does not apply to other engines', () => {
    expect(status(withFp({ ua: FIREFOX_UA, uaData: null, cdp: { prepareStackTrace: 0, nameReads: 0 } }), 'cdp_detected')).toBe('na')
  })
  it('admits the original trap says nothing on Chrome 138+', () => {
    expect(status(withFp({ cdp: undefined, cdpStackTrap: false }), 'cdp_detected')).toBe('na')
    const chrome120 = CHROME_UA.replace('Chrome/143', 'Chrome/120')
    expect(status(withFp({ ua: chrome120, cdp: undefined, cdpStackTrap: false }), 'cdp_detected')).toBe('pass')
    expect(status(withFp({ ua: chrome120, cdp: undefined, cdpStackTrap: true }), 'cdp_detected')).toBe('warn')
  })
})

describe('browser build and engine', () => {
  const bare = [{ brand: 'Chromium', version: '143' }, { brand: 'Not/A)Brand', version: '8' }]
  it('tells Chrome from the builds automation downloads', () => {
    expect(status(withFp({ uaData: { brands: [...bare, { brand: 'Google Chrome for Testing', version: '143' }], mobile: false, platform: 'macOS' } }), 'chrome_build')).toBe('fail')
    expect(status(withFp({ uaData: { brands: bare, mobile: false, platform: 'macOS' }, codecs: { h264: '', aac: '' } }), 'chrome_build')).toBe('fail')
    expect(status(withFp({ uaData: { brands: bare, mobile: false, platform: 'macOS' } }), 'chrome_build')).toBe('warn')
    expect(status(withFp({ uaData: { brands: [...bare, { brand: 'Microsoft Edge', version: '143' }], mobile: false, platform: 'macOS' } }), 'chrome_build')).toBe('pass')
  })
  it('catches a User-Agent whose engine belongs to another browser', () => {
    // Chrome emulating an iPhone still runs V8
    expect(status(withFp({ ua: IPHONE_UA }), 'js_engine')).toBe('fail')
    expect(status(withFp({ ua: IPHONE_UA, engine: { evalLength: 37, errorLineNumber: false, errorLine: true, stackTraceLimit: true } }), 'js_engine')).toBe('pass')
    expect(status(withFp({ ua: FIREFOX_UA, engine: { evalLength: 37, errorLineNumber: true, errorLine: false, stackTraceLimit: false } }), 'js_engine')).toBe('pass')
  })
})

describe('operating system story', () => {
  it('compares the graphics driver with the claimed OS', () => {
    const d3d = { unmaskedVendor: 'Google Inc. (NVIDIA)', unmaskedRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)' }
    expect(status(withFp({ webgl: d3d }), 'gpu_vs_os')).toBe('fail')
    expect(status(withFp({ ua: WINDOWS_UA, webgl: d3d }), 'gpu_vs_os')).toBe('pass')
    expect(status(withFp({ ua: WINDOWS_UA, webgl: { unmaskedRenderer: 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620, OpenGL 4.6)' } }), 'gpu_vs_os')).toBe('fail')
    // Linux on Apple hardware goes through Mesa: that is Linux, not macOS
    expect(status(withFp({ ua: LINUX_UA, webgl: { unmaskedRenderer: 'ANGLE (Apple, Apple M1, OpenGL 4.6 (Core Profile) Mesa 25.1)' } }), 'gpu_vs_os')).toBe('pass')
    // a software renderer names no operating system
    expect(status(withFp({ webgl: { unmaskedRenderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)' } }), 'gpu_vs_os')).toBe('pass')
  })
  it('compares installed fonts with the claimed OS', () => {
    const linuxFonts = ['Arial', 'DejaVu Sans', 'Liberation Sans']
    expect(status(withFp({ ua: WINDOWS_UA, fonts: linuxFonts }), 'fonts_vs_os')).toBe('fail')
    expect(status(withFp({ fonts: linuxFonts }), 'fonts_vs_os')).toBe('fail')
    expect(status(withFp({ ua: WINDOWS_UA, fonts: ['Arial', 'Segoe UI', 'Calibri'] }), 'fonts_vs_os')).toBe('pass')
    expect(status(withFp({ ua: LINUX_UA, fonts: linuxFonts }), 'fonts_vs_os')).toBe('pass')
    expect(status(withFp({ ua: IPHONE_UA, fonts: ['Arial'] }), 'fonts_vs_os')).toBe('na')
  })
  it('compares the speech voices with the claimed OS, once the browser has listed them', () => {
    const voices = (names: string[], elapsedMs = 6000): LiveObservation => ({ ...base, behavior: humanBehavior({ elapsedMs, voices: { total: names.length, local: names.length, names, changedAt: names.length ? 1500 : null } }) })
    const onWindows = (o: LiveObservation): LiveObservation => ({ ...o, fingerprint: fingerprint({ ua: WINDOWS_UA }) })
    const onLinux = (o: LiveObservation): LiveObservation => ({ ...o, fingerprint: fingerprint({ ua: LINUX_UA }) })
    const microsoft = ['Microsoft David - English (United States)', 'Microsoft Zira - English (United States)']
    expect(status(voices(MAC_VOICES), 'voices_vs_os')).toBe('pass')
    // measured: Chrome on a Mac sent a Windows User-Agent and still listed Apple's voices
    expect(result(onWindows(voices(MAC_VOICES)), 'voices_vs_os')).toMatchObject({ status: 'fail', summary: expect.stringContaining("Apple's") })
    expect(status(onWindows(voices(microsoft)), 'voices_vs_os')).toBe('pass')
    expect(status(voices(microsoft), 'voices_vs_os')).toBe('fail')
    expect(status(onLinux(voices(MAC_VOICES)), 'voices_vs_os')).toBe('fail')
    // one shared name is not a family
    expect(status(onWindows(voices(['Daniel', ...microsoft])), 'voices_vs_os')).toBe('pass')
    // none at all: expected on Linux, odd on a Mac, and unknown until the browser has had time to list them
    expect(status(onLinux(voices([])), 'voices_vs_os')).toBe('pass')
    expect(status(voices([]), 'voices_vs_os')).toBe('warn')
    expect(status(voices([], 1500), 'voices_vs_os')).toBe('na')
    expect(status(voices(['English (America)', 'Afrikaans']), 'voices_vs_os')).toBe('warn')
    expect(status({ ...base, behavior: humanBehavior({ voices: null }) }, 'voices_vs_os')).toBe('na')
  })
  it('checks the time zone name against the clock, daylight saving included', () => {
    expect(status(base, 'tz_offset')).toBe('pass')
    // Chicago in January is UTC-6 (offset 360), not UTC-5
    expect(status(withFp({ timezoneOffset: 300 }), 'tz_offset')).toBe('fail')
    expect(status(withFp({ timezoneOffset: 300, collectedAt: Date.UTC(2026, 6, 15, 18) }), 'tz_offset')).toBe('pass')
    expect(status(withFp({ timezone: 'Asia/Kolkata', timezoneOffset: -330 }), 'tz_offset')).toBe('pass')
    expect(status(withFp({ timezone: 'Not/AZone' }), 'tz_offset')).toBe('na')
  })
  it('notices a worker in a different time zone', () => {
    expect(status(withFp({ worker: { ...fingerprint().worker!, timezone: 'UTC' } }), 'scope_consistency')).toBe('fail')
  })
})

describe('environment', () => {
  it('warns on HTTP/1.1 only where browsers would have used HTTP/2', () => {
    expect(status(withFp({ nav: { nextHopProtocol: 'http/1.1', transferSize: 900, type: 'navigate' } }), 'http_version')).toBe('warn')
    expect(status(withFp({ nav: { nextHopProtocol: 'http/1.1', transferSize: 900, type: 'navigate' }, https: false }), 'http_version')).toBe('na')
    expect(status(withFp({ nav: { nextHopProtocol: 'h3', transferSize: 900, type: 'navigate' } }), 'http_version')).toBe('pass')
  })
  it('warns when the machine has no audio or video hardware', () => {
    expect(status(withFp({ mediaDevices: { audioinput: 0, audiooutput: 0, videoinput: 0 } }), 'media_devices')).toBe('warn')
    expect(status(withFp({ mediaDevices: null }), 'media_devices')).toBe('na')
  })
  it('warns when the window is bigger than its screen (an emulated screen)', () => {
    const fp = fingerprint()
    expect(status(withFp({ screen: { ...fp.screen, width: 1280, height: 720, availWidth: 1280, availHeight: 720 }, window: { ...fp.window, innerWidth: 1280, innerHeight: 720, outerWidth: 1280, outerHeight: 807 } }), 'window_geometry')).toBe('warn')
  })
})

describe('recorded input patterns', () => {
  const typed = (holds: number[], gap: number): Partial<BehaviorData> => {
    const keys: BehaviorData['keys'] = []
    let t = 1000
    for (const h of holds) {
      keys.push({ t: Math.round(t), type: 'down', isTrusted: true, kind: 'char' })
      keys.push({ t: Math.round(t + h), type: 'up', isTrusted: true, kind: 'char' })
      t += h + gap
    }
    return { keys, keyHolds: holds }
  }
  const withBehavior = (b: Partial<BehaviorData>): LiveObservation => ({ ...base, behavior: humanBehavior(b) })

  it('fails keys released the instant they were pressed', () => {
    expect(status(withBehavior(typed([1.1, 0.4, 0.8, 0.6, 1.2, 0.9], 120)), 'key_dwell')).toBe('fail')
  })
  it('fails keys spaced out by a delay but chained end to start', () => {
    // Playwright type({ delay: 60 }): each key held 60 ms, the next pressed half a millisecond after the release
    expect(status(withBehavior(typed([62, 63, 61, 62, 63, 62], 0.5)), 'key_dwell')).toBe('fail')
  })
  it('passes a person, and steps aside for on-screen keyboards', () => {
    expect(status(base, 'key_dwell')).toBe('pass')
    expect(status({ ...withBehavior(typed([1, 1, 1, 1], 100)), fingerprint: fingerprint({ ua: IPHONE_UA, maxTouchPoints: 5, pointerFine: false }) }, 'key_dwell')).toBe('na')
    expect(status(withBehavior({ keyHolds: [90] }), 'key_dwell')).toBe('na')
  })
  it('fails a mouse press with no pressure, and warns on an instant one', () => {
    expect(status(withBehavior({ presses: [{ t: 10, pointerType: 'mouse', pressure: 0, buttons: 1, holdMs: 1.5 }] }), 'pointer_press')).toBe('fail')
    expect(status(withBehavior({ presses: [{ t: 10, pointerType: 'mouse', pressure: 0.5, buttons: 1, holdMs: 0.1 }] }), 'pointer_press')).toBe('warn')
    expect(status(withBehavior({ presses: [{ t: 10, pointerType: 'touch', pressure: 0, buttons: 1, holdMs: 80 }] }), 'pointer_press')).toBe('na')
    expect(status(base, 'pointer_press')).toBe('pass')
  })
  it('does not mistake a click made from the keyboard for a scripted one', () => {
    const mouse = { t: 5200, x: 410, y: 220, isTrusted: true, target: 'input#task-code-input', dx: -60, dy: 3, w: 400, h: 44, movesBefore: 22, pointerType: 'mouse' }
    // measured in Chrome and Firefox: Enter in a field, or Enter or Space on a button, clicks the button at (0,0)
    const enter = { t: 9000, x: 0, y: 0, isTrusted: true, target: 'button#submit-button', dx: null, dy: null, w: null, h: null, movesBefore: 0, pointerType: 'mouse', keyboard: true }
    const clicks = (list: BehaviorData['clicks']): LiveObservation => ({ ...base, behavior: humanBehavior({ clicks: list }) })
    expect(status(clicks([mouse, enter]), 'mouse_presence')).toBe('pass')
    expect(status(clicks([mouse, enter]), 'click_precision')).toBe('pass')
    expect(status(clicks([enter]), 'mouse_presence')).toBe('na')
    expect(status(clicks([enter]), 'click_precision')).toBe('na')
    // a run stored before the recorder marked keyboard clicks: recognised by its shape
    const stored = { ...enter, dx: -880, dy: -603, w: 96, h: 44, keyboard: undefined }
    expect(status(clicks([mouse, stored]), 'mouse_presence')).toBe('pass')
    expect(status(clicks([mouse, stored]), 'click_precision')).toBe('pass')
    // el.click() has the same shape but is not trusted, and still fails
    const scripted = { ...stored, isTrusted: false }
    expect(status(clicks([mouse, scripted]), 'click_precision')).toBe('fail')
    expect(status(clicks([mouse, scripted]), 'mouse_presence')).toBe('warn')
  })
  it('flags matching interface names without identifying the operator', () => {
    const r = result(withBehavior({ agentUi: ['Claude in Chrome: #claude-agent-glow-border'] }), 'agent_ui')
    expect(r.status).toBe('fail')
    expect(r.summary).toContain('unverified')
    expect(analyzeLive(withBehavior({ agentUi: ['Claude in Chrome: #claude-agent-glow-border'] }), at, at).verdict).toMatchObject({ level: 2, caughtAt: 'advanced' })
  })
})

describe('runs recorded before these checks existed', () => {
  it('are left unscored by them rather than guessed at', () => {
    const fp = fingerprint()
    for (const k of ['cdp', 'engine', 'codecs', 'mediaDevices', 'nav', 'https', 'collectedAt', 'gpuMath'] as const) delete fp[k]
    fp.uaData = null
    const b = humanBehavior()
    delete b.presses
    delete b.keyHolds
    delete b.agentUi
    delete b.voices
    const a = analyzeLive({ ...base, fingerprint: fp, behavior: b }, at, at)
    const byId = Object.fromEntries(a.signals.map((s) => [s.id, s.status]))
    for (const id of ['cdp_detected', 'chrome_build', 'js_engine', 'media_devices', 'http_version', 'fp_gpu_math', 'key_dwell', 'pointer_press', 'agent_ui', 'voices_vs_os']) expect(byId[id], id).toBe('na')
    expect(a.verdict.level).toBe(1)
  })
})

describe('what the first runs against real agents showed', () => {
  const withBehavior = (b: Partial<BehaviorData>): LiveObservation => ({ ...base, behavior: humanBehavior(b) })
  /** `n` characters, each held `hold` ms, the next pressed `gap` ms after the last was released */
  const keyLog = (n: number, hold: number, gap: number): BehaviorData['keys'] => {
    const keys: BehaviorData['keys'] = []
    for (let i = 0, t = 9200; i < n; i++, t += hold + gap) {
      keys.push({ t, type: 'down', isTrusted: true, kind: 'char' })
      keys.push({ t: t + hold, type: 'up', isTrusted: true, kind: 'char' })
    }
    return keys
  }
  const inputs = (keys: BehaviorData['keys']): BehaviorData['inputs'] => keys.filter((k) => k.type === 'down').map((k) => ({ t: k.t + 2, inputType: 'insertText', isTrusted: true, hadKeydownWithin50ms: true }))

  it('flags a phrase with a very short median gap between keys', () => {
    // a cloud browser agent: twenty characters in about 130 ms, each key 5 to 9 ms after the last
    const keys = keyLog(20, 4, 2)
    const r = result(withBehavior({ keys, inputs: inputs(keys), keyHolds: [] }), 'typing_rhythm')
    expect(r.status).toBe('fail')
    expect(r.summary).toMatch(/Recorded 20 character keys in \d+ ms with a median gap of 6 ms\./)
    // a fast typist, about 60 ms a key, still passes
    const fast = keyLog(20, 45, 15).map((k, i) => ({ ...k, t: k.t + (i % 4) * 7 }))
    expect(status(withBehavior({ keys: fast, inputs: inputs(fast), keyHolds: Array(20).fill(45) }), 'typing_rhythm')).not.toBe('fail')
  })
  it('times key holds from the event log when the keys carried no code to time them by', () => {
    // the same agent: its key events had no code, so the recorder stored no holds for a run made before the fix
    const keys = keyLog(20, 4, 2)
    const r = result(withBehavior({ keys, inputs: inputs(keys), keyHolds: [] }), 'key_dwell')
    expect(r.status).toBe('fail')
    expect(r.evidence).toMatchObject({ keys: 20, medianHoldMs: 4, timedFrom: expect.stringContaining('event log') })
    // nothing typed at all is still nothing to judge
    expect(status(withBehavior({ keys: [], inputs: [], keyHolds: [] }), 'key_dwell')).toBe('na')
  })
  it('does not hold a pasted phrase against the visitor', () => {
    const r = result(withBehavior({ keys: [], keyHolds: [], pastes: 1, inputs: [{ t: 4000, inputType: 'insertFromPaste', isTrusted: true, hadKeydownWithin50ms: false }] }), 'typing_rhythm')
    expect(r.status).toBe('info')
  })
  it('accepts Safari requests without Upgrade-Insecure-Requests', () => {
    const without = (ua: string) => {
      const page = request({}, { 'user-agent': ua })
      delete page.headers['upgrade-insecure-requests']
      return { ...base, page }
    }
    const SAFARI_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15'
    expect(status(without(SAFARI_UA), 'hdr_shape')).toBe('pass')
    expect(status(without(IPHONE_UA), 'hdr_shape')).toBe('pass')
    expect(result(without(CHROME_UA), 'hdr_shape')).toMatchObject({ status: 'warn', summary: 'Missing: upgrade-insecure-requests' })
  })
  it('recognises an agent extension that hides its controls by the shape of what it leaves', () => {
    const host = 'Claude in Chrome, by shape: an unnamed <div> under <body> holding a closed shadow root'
    const icon = "Claude in Chrome, by shape: the page's icon was pointed at a data: URL"
    // one mark could be another extension built the same way; both together are taken as the agent
    expect(result(withBehavior({ agentUi: [host] }), 'agent_ui')).toMatchObject({ status: 'warn', summary: expect.stringContaining('Another extension') })
    expect(result(withBehavior({ agentUi: [host, icon] }), 'agent_ui').status).toBe('fail')
    expect(analyzeLive(withBehavior({ agentUi: [host] }), at, at).verdict.level).toBe(1)
    expect(analyzeLive(withBehavior({ agentUi: [host, icon] }), at, at).verdict).toMatchObject({ level: 2, caughtAt: 'advanced' })
  })
})
