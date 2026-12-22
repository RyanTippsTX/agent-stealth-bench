import { describe, expect, it } from 'vitest'
import { fnv } from '~/probe/hash'
import { isPixelRow, type GpuMath } from '~/probe/gpu'
import {
  DEVICE_FONTS,
  browserIdSource,
  buildComponents,
  compare,
  coreBucket,
  decodeShared,
  deviceIdSource,
  encodeShared,
  fontBits,
  gpuFamily,
  ipNetwork,
  rowAgreement,
  shortId,
  similarity,
  toShared,
  type DeviceRaw,
  type ServerSeen,
} from './device-id'

// Invented machines, shaped like what real browsers report (the differences between the three browsers
// mirror what was measured on one Mac: see docs/device-fingerprinting.md).

function gpu(seed: string, noisy = false): GpuMath {
  // a noisy browser returns junk for the rows that can't be majority-voted
  const rows = Array.from({ length: 40 }, (_, i) => fnv(`${noisy && isPixelRow(i) ? 'noise' : seed}-${i}`) + fnv(`${i}-${seed}`))
  return { rows, hash: fnv(rows.join('')), count: 160, noisy }
}

const MAC_FONTS = DEVICE_FONTS.filter((f) => !/Segoe|Calibri|Cambria|Consolas|Candara|Constantia|Corbel|Franklin|Linotype|YaHei|Meiryo|Malgun|MS Gothic|Bahnschrift|Ebrima|Gabriola|Sitka|Cascadia|Aptos|DejaVu|Liberation|Cantarell|Ubuntu|Noto|Droid|Nimbus|FreeSans|Roboto|Lato|Montserrat|Fira|Source Code|Hack|Inconsolata|Myriad|Minion|Proxima|Open Sans/.test(f))
const WIN_FONTS = DEVICE_FONTS.filter((f) => /Segoe|Calibri|Cambria|Consolas|Candara|Constantia|Corbel|Franklin|Linotype|YaHei|Meiryo|Malgun|MS Gothic|Bahnschrift|Ebrima|Gabriola|Sitka|Cascadia|Arial|Times|Courier|Georgia|Verdana|Tahoma|Trebuchet|Comic|Impact/.test(f))
const MAC_VOICES = ['Samantha', 'Fred', 'Daniel', 'Karen', 'Moira', 'Tessa', 'Alice', 'Amélie', 'Anna', 'Kyoko', 'Mónica', 'Thomas', 'Tingting', 'Yuna']

function chrome(over: Partial<DeviceRaw> = {}): DeviceRaw {
  return {
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36',
    platform: 'MacIntel',
    brave: false,
    archByte: 255,
    cores: 6,
    deviceMemory: 8,
    maxTouchPoints: 0,
    screen: { width: 1536, height: 960, colorDepth: 30, dpr: 2 },
    timezone: 'Europe/Lisbon',
    languages: ['en-GB', 'en'],
    webgl: { vendor: 'Google Inc. (Intel)', renderer: 'ANGLE (Intel, ANGLE Metal Renderer: Intel(R) UHD Graphics 630, Unspecified Version)', paramsHash: 'aaaa000000000001' },
    gpuMath: gpu('intel-630'),
    audio: { sampleRate: 48000, maxChannelCount: 2 },
    display: { gamut: 'p3', hdr: true },
    prefs: { dark: true, reducedMotion: false, moreContrast: false, forcedColors: false, finePointer: true, hover: true },
    fonts: [...MAC_FONTS],
    voices: [...MAC_VOICES],
    canvasHash: 'c0000000000000c1',
    audioHash: 'a0000000000000c1',
    mathHash: 'f0000000000000c1',
    ...over,
  }
}

/** The same machine in Firefox: rounded GPU model, its own rendering hashes, same everything else. */
const firefox = (over: Partial<DeviceRaw> = {}) =>
  chrome({
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:160.0) Gecko/20100101 Firefox/160.0',
    deviceMemory: null,
    webgl: { vendor: 'Google Inc. (Intel)', renderer: 'ANGLE (Intel, ANGLE Metal Renderer: Intel(R) HD Graphics 400), or similar', paramsHash: 'bbbb000000000002' },
    canvasHash: 'c0000000000000f2',
    audioHash: 'a0000000000000f2',
    mathHash: 'f0000000000000f2',
    ...over,
  })

/** The same machine in Safari: GPU name hidden, logical cores counted, extra novelty voices. */
const safari = (over: Partial<DeviceRaw> = {}) =>
  chrome({
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15',
    deviceMemory: null,
    cores: 8,
    languages: ['en-GB'],
    webgl: { vendor: 'Apple Inc.', renderer: 'Apple GPU', paramsHash: 'cccc000000000003' },
    voices: [...MAC_VOICES, 'Albert', 'Bad News', 'Bells', 'Zarvox'],
    canvasHash: 'c0000000000000a3',
    audioHash: 'a0000000000000a3',
    mathHash: 'f0000000000000a3',
    ...over,
  })

const HOME: ServerSeen = { ip: '198.51.100.24', asn: 64500, org: 'Example Broadband', city: 'Lisbon', country: 'PT', ja4: 't13d1517h2_8daaf6152771_cb7bf5808d99' }

async function profile(raw: DeviceRaw, server: ServerSeen = HOME) {
  const components = buildComponents(raw, server)
  const deviceId = await shortId(deviceIdSource(components))
  const browserId = await shortId(browserIdSource(components))
  return { components, deviceId, browserId, shared: toShared(components, deviceId, browserId) }
}

async function match(a: DeviceRaw, b: DeviceRaw, serverA: ServerSeen = HOME, serverB: ServerSeen = HOME) {
  const mine = await profile(a, serverA)
  const theirs = await profile(b, serverB)
  // through the link, as the page does it
  return compare(mine.components, mine, decodeShared(encodeShared(theirs.shared))!)
}

describe('normalising what browsers report', () => {
  it('reduces a GPU description to its maker', () => {
    expect(gpuFamily(chrome().webgl)).toBe('intel')
    expect(gpuFamily(firefox().webgl)).toBe('intel')
    expect(gpuFamily({ vendor: 'Google Inc. (Apple)', renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Pro, Unspecified Version)', paramsHash: null })).toBe('apple')
    expect(gpuFamily({ vendor: 'Google Inc. (NVIDIA)', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)', paramsHash: null })).toBe('nvidia')
    expect(gpuFamily({ vendor: 'Google Inc. (Google)', renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)', paramsHash: null })).toBe('software')
  })

  it('treats Safari\'s "Apple GPU" as hidden, because Safari says it on Intel Macs too', () => {
    expect(gpuFamily(safari().webgl)).toBeNull()
  })

  it('buckets core counts the way Safari reports them', () => {
    expect([2, 4, 6, 8, 12, 24].map(coreBucket)).toEqual([4, 4, 4, 8, 8, 8])
    expect(coreBucket(null)).toBeNull()
  })

  it('finds the network an address belongs to', () => {
    expect(ipNetwork('198.51.100.24')).toBe('198.51.100')
    expect(ipNetwork('2001:db8:85a3:8d3:1319:8a2e:370:7348')).toBe('2001:db8:85a3:8d3')
    expect(ipNetwork('2001:0db8:85a3:08d3::7348')).toBe('2001:db8:85a3:8d3')
    expect(ipNetwork('2001:db8::1')).toBe('2001:db8:0:0')
  })

  it('packs the font list into a bitmap', () => {
    expect(fontBits([])).toMatch(/^0+$/)
    expect(fontBits([...DEVICE_FONTS])).toMatch(/^f+[137f]$/)
    expect(fontBits([DEVICE_FONTS[0]])[0]).toBe('1')
    expect(fontBits([DEVICE_FONTS[5]])[1]).toBe('2')
  })
})

describe('comparing one attribute', () => {
  it('scores a font set that sits inside another as a full match', () => {
    const all = fontBits([...MAC_FONTS])
    const fewer = fontBits(MAC_FONTS.slice(0, MAC_FONTS.length - 6))
    expect(similarity('bits', all, fewer)).toBe(1)
    expect(similarity('bits', all, fontBits([...WIN_FONTS]))).toBeLessThan(0.5)
  })

  it('scores voice lists by what they share', () => {
    const key = (names: string[]) => names.map((n) => fnv(n).slice(0, 4)).join('.')
    expect(similarity('tokens', key(MAC_VOICES), key([...MAC_VOICES, 'Zarvox']))).toBe(1)
    expect(similarity('tokens', key(MAC_VOICES), key(['Microsoft David', 'Microsoft Zira']))).toBe(0)
  })

  it('counts GPU arithmetic only when (nearly) all of it agrees', () => {
    const a = Array.from({ length: 40 }, (_, i) => `r${i}`)
    const oneOff = a.map((r, i) => (i === 7 ? 'zz' : r))
    const halfOff = a.map((r, i) => (i % 2 ? 'zz' : r))
    expect(similarity('rows', a.join('.'), a.join('.'))).toBe(1)
    expect(similarity('rows', a.join('.'), oneOff.join('.'))).toBe(0.5)
    // different GPUs agree on the easy sums, which is not evidence of anything
    expect(similarity('rows', a.join('.'), halfOff.join('.'))).toBe(0)
  })

  it('skips rows a noisy browser could not vouch for', () => {
    expect(rowAgreement('a.b.-.d', 'a.b.c.d')).toBe(1)
    expect(rowAgreement('a.b.-.d', 'a.x.c.d')).toBeCloseTo(2 / 3)
    expect(rowAgreement('-.-', '-.-')).toBe(0)
  })

  it('tells the same address from the same network from neither', async () => {
    const key = (ip: string) => buildComponents(chrome(), { ...HOME, ip }).find((c) => c.id === 'ip')!.key!
    expect(similarity('ip', key('198.51.100.24'), key('198.51.100.24'))).toBe(1)
    expect(similarity('ip', key('198.51.100.24'), key('198.51.100.99'))).toBe(0.6)
    expect(similarity('ip', key('198.51.100.24'), key('203.0.113.5'))).toBe(0)
    expect(similarity('ip', key('2001:db8:1:2:aaaa::1'), key('2001:db8:1:2:bbbb::2'))).toBe(0.6)
  })
})

describe('the two IDs', () => {
  it('gives one Device ID to three browsers on the same machine, and three Browser IDs', async () => {
    const [c, f, s] = await Promise.all([profile(chrome()), profile(firefox()), profile(safari())])
    expect(c.deviceId).toMatch(/^[0-9a-f]{12}$/)
    expect(f.deviceId).toBe(c.deviceId)
    expect(s.deviceId).toBe(c.deviceId)
    expect(new Set([c.browserId, f.browserId, s.browserId]).size).toBe(3)
  })

  it('keeps the Device ID when the network changes or the browser adds readback noise', async () => {
    const base = await profile(chrome())
    expect((await profile(chrome(), { ip: '203.0.113.5', asn: 64999, city: 'Porto' })).deviceId).toBe(base.deviceId)
    expect((await profile(chrome({ gpuMath: gpu('intel-630', true), canvasHash: 'noise' }))).deviceId).toBe(base.deviceId)
  })

  it('keeps the Device ID when a browser reports cores or the GPU name differently', async () => {
    const base = await profile(chrome())
    expect((await profile(chrome({ cores: 12, webgl: null }))).deviceId).toBe(base.deviceId)
  })

  it('changes the Device ID for different hardware, system or time zone', async () => {
    const base = (await profile(chrome())).deviceId
    for (const other of [
      chrome({ gpuMath: gpu('amd-5300m') }),
      chrome({ archByte: 127 }),
      chrome({ timezone: 'Europe/Madrid' }),
      chrome({ screen: { width: 1512, height: 982, colorDepth: 30, dpr: 2 } }),
      chrome({ maxTouchPoints: 5 }),
      chrome({ ua: chrome().ua.replace('Macintosh; Intel Mac OS X 10_15_7', 'Windows NT 10.0; Win64; x64') }),
    ]) {
      expect((await profile(other)).deviceId).not.toBe(base)
    }
  })

  it('changes the Browser ID when only the canvas noise changes (a new Firefox session)', async () => {
    const a = await profile(firefox())
    const b = await profile(firefox({ canvasHash: 'c00000000000ffff' }))
    expect(b.browserId).not.toBe(a.browserId)
    expect(b.deviceId).toBe(a.deviceId)
  })
})

describe('matching two browsers', () => {
  it('calls three browsers on one machine and one address the same device', async () => {
    for (const [a, b] of [[chrome(), firefox()], [chrome(), safari()], [firefox(), safari()], [safari(), chrome()]]) {
      const r = await match(a, b)
      expect(r.sameDeviceId).toBe(true)
      expect(r.sameBrowserId).toBe(false)
      expect(r.deviceScore).toBeGreaterThanOrEqual(0.9)
      expect(r.verdict).toBe('same')
    }
  })

  it('does not count what a browser hides against the match', async () => {
    const r = await match(chrome(), safari())
    expect(r.rows.gpu_vendor.similarity).toBeNull() // Safari hides the GPU maker
    expect(r.rows.cores.similarity).toBe(0) // 6 physical vs 12 logical: a known disagreement, weighted low
    expect(r.rows.voices.similarity).toBe(1) // Safari lists extra voices; Chrome's all appear in it
  })

  it('still matches a private window that hides fonts and adds noise', async () => {
    const r = await match(chrome(), firefox({ fonts: MAC_FONTS.slice(0, MAC_FONTS.length - 6), gpuMath: gpu('intel-630', true), voices: null }))
    expect(r.rows.fonts.similarity).toBe(1)
    expect(r.rows.gpu_math.similarity).toBe(1)
    expect(r.rows.voices.similarity).toBeNull()
    expect(r.verdict).toBe('same')
  })

  it('says "probably" when the address differs but the network is close', async () => {
    expect((await match(chrome(), firefox(), HOME, { ...HOME, ip: '198.51.100.77' })).verdict).toBe('probable')
    // one browser on IPv6, the other on IPv4, same provider and city
    expect((await match(chrome(), firefox(), HOME, { ...HOME, ip: '2001:db8:1:2::9' })).verdict).toBe('probable')
  })

  it('cannot tell the same machine on another network from its twin', async () => {
    const r = await match(chrome(), firefox(), HOME, { ip: '203.0.113.5', asn: 64999, org: 'Other Net', city: 'Porto', country: 'PT' })
    expect(r.network).toBe('different')
    expect(r.verdict).toBe('twin')
    expect((await match(chrome(), firefox(), HOME, { ip: null })).verdict).toBe('twin')
  })

  it('tells a newer Mac from this one', async () => {
    const m3 = chrome({
      archByte: 127,
      cores: 12,
      screen: { width: 1512, height: 982, colorDepth: 30, dpr: 2 },
      webgl: { vendor: 'Google Inc. (Apple)', renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Pro, Unspecified Version)', paramsHash: 'dddd' },
      gpuMath: gpu('apple-m3'),
    })
    const r = await match(chrome(), m3)
    expect(r.sameDeviceId).toBe(false)
    expect(r.deviceScore).toBeLessThan(0.7)
    expect(r.verdict).toBe('different')
  })

  it('tells a Windows PC on the same Wi-Fi from this Mac', async () => {
    const pc = chrome({
      ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36',
      platform: 'Win32',
      cores: 16,
      screen: { width: 1920, height: 1080, colorDepth: 24, dpr: 1 },
      webgl: { vendor: 'Google Inc. (NVIDIA)', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)', paramsHash: 'eeee' },
      gpuMath: gpu('nvidia-4070'),
      display: { gamut: 'srgb', hdr: false },
      fonts: [...WIN_FONTS],
      voices: ['Microsoft David', 'Microsoft Zira', 'Microsoft Mark'],
    })
    const r = await match(chrome(), pc)
    expect(r.network).toBe('address')
    expect(r.deviceScore).toBeLessThan(0.5)
    expect(r.verdict).toBe('different')
  })

  it('calls a twin with a few settings changed "similar", not "same"', async () => {
    const r = await match(chrome(), chrome({ gpuMath: gpu('intel-630-older-driver'), prefs: { ...chrome().prefs, dark: false } }))
    expect(r.verdict).toBe('similar')
  })
})

describe('the comparison link', () => {
  it('round-trips, including non-ASCII text', async () => {
    const p = await profile(chrome({ timezone: 'America/São_Paulo' }))
    const back = decodeShared(encodeShared(p.shared))
    expect(back).toEqual(p.shared)
    expect(encodeShared(p.shared)).toMatch(/^[A-Za-z0-9_-]+$/)
  })

  it('carries only what the comparison needs, and not the address itself', async () => {
    const p = await profile(chrome())
    const json = JSON.stringify(p.shared)
    expect(json).not.toContain(HOME.ip!)
    expect(json).not.toContain('Mozilla/5.0')
    expect(Object.keys(p.shared.c)).not.toContain('canvas')
    expect(encodeShared(p.shared).length).toBeLessThan(4000)
  })

  it('rejects anything that is not one of its own links', () => {
    expect(decodeShared('')).toBeNull()
    expect(decodeShared('not base64 !!')).toBeNull()
    expect(decodeShared(btoa('{"v":2}'))).toBeNull()
    expect(decodeShared(btoa('[1,2,3]'))).toBeNull()
  })
})
