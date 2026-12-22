/**
 * Cross-browser device recognition for the /fingerprint demo.
 *
 * An ordinary browser fingerprint (canvas, audio, fonts, User-Agent…) changes when you switch browsers,
 * because most of it measures the browser. This module separates what belongs to the machine from what
 * belongs to the browser:
 *
 *   - a Device ID, hashed only from attributes that are the same in every browser on a machine
 *   - a Browser ID, hashed from everything that is stable inside one browser
 *   - a weighted comparison of two browsers' attributes, for attributes too soft to put in a hash
 *
 * Everything here is pure, so it can be tested without a browser. The measuring is in probe/device.ts.
 */
import { fnv } from '~/probe/hash'
import { isPixelRow, type GpuMath } from '~/probe/gpu'
import { parseUa } from './signals/ua'

/** What the page measures (probe/device.ts). */
export interface DeviceRaw {
  ua: string
  platform: string
  /** Brave randomises several of these on purpose, so they can't be trusted there */
  brave: boolean
  /** top byte of a float32 NaN made by Infinity - Infinity: 255 on x86, 127 on ARM */
  archByte: number
  cores: number | null
  deviceMemory: number | null
  maxTouchPoints: number
  screen: { width: number; height: number; colorDepth: number; dpr: number }
  timezone: string
  languages: string[]
  webgl: { vendor: string; renderer: string; paramsHash: string | null } | null
  gpuMath: GpuMath | null
  audio: { sampleRate: number; maxChannelCount: number } | null
  display: { gamut: string | null; hdr: boolean }
  prefs: { dark: boolean; reducedMotion: boolean; moreContrast: boolean; forcedColors: boolean; finePointer: boolean; hover: boolean }
  /** which of DEVICE_FONTS are installed */
  fonts: string[]
  /** names of the operating system's own text-to-speech voices; null when the browser lists none */
  voices: string[] | null
  canvasHash: string | null
  audioHash: string | null
  mathHash: string
}

/** What the server saw of the same visit. */
export interface ServerSeen {
  ip: string | null
  asn?: number
  org?: string
  city?: string
  country?: string
  ja4?: string | null
}

export type Layer = 'hardware' | 'system' | 'network' | 'browser'

export const LAYERS: { key: Layer; title: string; blurb: string }[] = [
  { key: 'hardware', title: 'Hardware', blurb: 'The physical machine: processor, graphics chip, display, audio. Every browser on it sits on the same parts.' },
  { key: 'system', title: 'Operating system', blurb: 'Settings and files the browsers share because the OS owns them: time zone, installed fonts, voices, appearance.' },
  { key: 'network', title: 'Network', blurb: 'Seen by the server, not the page. Every browser on the machine leaves through the same connection.' },
  { key: 'browser', title: 'This browser only', blurb: 'The classic fingerprint. These measure the browser engine as much as the device, so they change when you switch browsers.' },
]

/**
 * Whether the GPU arithmetic signature is part of the Device ID hash, or only of the comparison.
 * It is by far the most identifying attribute that survives a change of browser.
 */
export const GPU_MATH_IN_DEVICE_ID = true

type MatchKind = 'exact' | 'bits' | 'tokens' | 'rows' | 'ip' | 'none'

export interface Component {
  id: string
  layer: Layer
  label: string
  /** shown to the reader */
  value: string
  /** normalised form used for hashing and matching; null when this browser doesn't give a usable answer */
  key: string | null
  match: MatchKind
  /** goes into the Device ID hash */
  strict: boolean
  /** what the Device ID hashes, where that is narrower than the key */
  hashKey?: string | null
  /** shown in place of the value in a comparison link */
  shareValue?: string
  /** weight in the cross-browser comparison (0 for browser-only attributes) */
  weight: number
  how: string
  limits: string
}

/**
 * Fonts probed for the device comparison: OS-bundled ones (which also reveal the OS version) and ones
 * that arrive with common applications.
 */
export const DEVICE_FONTS = [
  // Apple
  'Helvetica Neue', 'Menlo', 'Monaco', 'Lucida Grande', 'Avenir', 'Avenir Next', 'Futura', 'Gill Sans', 'Optima', 'Palatino', 'Geneva', 'Baskerville',
  'Didot', 'American Typewriter', 'Chalkboard', 'Marker Felt', 'Zapfino', 'Apple Chancery', 'Hoefler Text', 'PingFang SC', 'Hiragino Sans',
  'Apple SD Gothic Neo', 'Songti SC', 'Skia', 'Papyrus', 'Phosphate', 'Rockwell', 'Copperplate', 'Charter', 'Seravek', 'Iowan Old Style', 'Athelas',
  'Superclarendon', 'DIN Alternate', 'Bradley Hand', 'Noteworthy', 'SignPainter', 'Trattatello', 'Luminari', 'Herculanum', 'Chalkduster',
  'Snell Roundhand', 'Big Caslon', 'Bodoni 72', 'Cochin', 'PT Sans', 'PT Serif', 'PT Mono', 'STIX Two Text', 'New York', 'SF Pro Text', 'SF Mono',
  // Microsoft
  'Segoe UI', 'Segoe UI Variable', 'Calibri', 'Cambria', 'Consolas', 'Candara', 'Constantia', 'Corbel', 'Franklin Gothic Medium', 'Palatino Linotype',
  'Microsoft YaHei', 'Meiryo', 'Malgun Gothic', 'MS Gothic', 'Bahnschrift', 'Ebrima', 'Gabriola', 'Sitka Text', 'Cascadia Code', 'Aptos',
  // Linux
  'DejaVu Sans', 'Liberation Sans', 'Cantarell', 'Ubuntu', 'Noto Sans', 'Droid Sans', 'Nimbus Sans', 'FreeSans',
  // everywhere, or installed by applications and by hand
  'Arial', 'Arial Black', 'Arial Narrow', 'Times New Roman', 'Courier New', 'Georgia', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Comic Sans MS', 'Impact',
  // (not Inter or JetBrains Mono: this site loads those itself)
  'Andale Mono', 'Brush Script MT', 'Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Fira Code', 'Source Code Pro', 'Hack',
  'Inconsolata', 'Myriad Pro', 'Minion Pro', 'Proxima Nova', 'Helvetica',
] as const

const GPU_FAMILIES: [family: string, re: RegExp][] = [
  ['software', /swiftshader|llvmpipe|softpipe|lavapipe|software|basic render/i],
  ['apple', /\bapple\b/i],
  ['nvidia', /nvidia|geforce|quadro|\brtx\b|\bgtx\b/i],
  ['amd', /\bamd\b|\bati\b|radeon/i],
  ['intel', /intel|\biris\b|\buhd\b/i],
  ['qualcomm', /adreno|qualcomm/i],
  ['arm', /\bmali\b|mali-|immortalis/i],
  ['imagination', /powervr/i],
  ['samsung', /xclipse/i],
  ['virtual', /vmware|virtualbox|parallels|virgl|qxl|hyper-v/i],
]

/**
 * Who made the GPU. Browsers disagree on the model (Chrome names it, Firefox rounds it to a similar one)
 * but agree on the maker. Safari answers "Apple GPU" on every Apple device, Intel Macs included, so
 * that answer says nothing and counts as hidden.
 */
export function gpuFamily(webgl: DeviceRaw['webgl']): string | null {
  if (!webgl || /^apple gpu$/i.test(webgl.renderer.trim())) return null
  const s = `${webgl.vendor} ${webgl.renderer}`
  return GPU_FAMILIES.find(([, re]) => re.test(s))?.[0] ?? null
}

/** Safari reports 8 for eight or more cores and 4 for fewer, so every browser's answer is bucketed the same way. */
export const coreBucket = (cores: number | null) => (cores == null ? null : cores >= 8 ? 8 : 4)

export const archName = (byte: number) => (byte === 255 ? 'x86' : byte === 127 ? 'arm' : `other-${byte}`)

/** A bitmap of DEVICE_FONTS as hex: compact enough for a link, and two of them can be compared bit by bit. */
export function fontBits(installed: string[]): string {
  const have = new Set(installed)
  let hex = ''
  for (let i = 0; i < DEVICE_FONTS.length; i += 4) {
    let nibble = 0
    for (let b = 0; b < 4; b++) if (have.has(DEVICE_FONTS[i + b])) nibble |= 1 << b
    hex += nibble.toString(16)
  }
  return hex
}

const popcount = (hex: string) => Array.from(hex).reduce((n, c) => n + (parseInt(c, 16) || 0).toString(2).replace(/0/g, '').length, 0)

/**
 * How much of the smaller set the larger one contains: |A ∩ B| / min(|A|, |B|).
 * Browsers on one machine rarely list the same fonts or voices: one hides what the user installed, another
 * adds novelty voices. What they list is a subset of what is there, so containment is the fair measure
 * (plain overlap would punish a browser for showing less).
 */
function containment(shared: number, a: number, b: number): number {
  const smaller = Math.min(a, b)
  return smaller ? shared / smaller : 0
}

function bitContainment(a: string, b: string): number {
  let both = ''
  for (let i = 0; i < Math.max(a.length, b.length); i++) both += ((parseInt(a[i] ?? '0', 16) || 0) & (parseInt(b[i] ?? '0', 16) || 0)).toString(16)
  return containment(popcount(both), popcount(a), popcount(b))
}

function tokenContainment(a: string, b: string): number {
  const x = new Set(a.split('.').filter(Boolean))
  const y = new Set(b.split('.').filter(Boolean))
  return containment([...x].filter((t) => y.has(t)).length, x.size, y.size)
}

/** Share of positions that agree, skipping positions either side left out ("-"). */
export function rowAgreement(a: string, b: string): number {
  const x = a.split('.')
  const y = b.split('.')
  let same = 0
  let of = 0
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (x[i] === '-' || y[i] === '-') continue
    of++
    if (x[i] === y[i]) same++
  }
  return of ? same / of : 0
}

/** The network an address belongs to: the first three bytes of an IPv4, the /64 of an IPv6. */
export function ipNetwork(ip: string): string {
  if (!ip.includes(':')) return ip.split('.').slice(0, 3).join('.')
  const [head, tail = ''] = ip.split('::')
  const h = head.split(':').filter(Boolean)
  const t = ip.includes('::') ? tail.split(':').filter(Boolean) : []
  const full = ip.includes('::') ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h
  return full.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '').toLowerCase()).join(':')
}

export function similarity(kind: MatchKind, a: string, b: string): number {
  if (kind === 'bits') return bitContainment(a, b)
  if (kind === 'tokens') return tokenContainment(a, b)
  if (kind === 'rows') {
    // Easy sums come out the same on every GPU, so partial agreement is the normal state between two
    // different chips and counts for nothing. Only (near-)total agreement is evidence.
    const agree = rowAgreement(a, b)
    return agree === 1 ? 1 : agree >= 0.95 ? 0.5 : 0
  }
  if (kind === 'ip') {
    const [ipA, netA] = a.split('/')
    const [ipB, netB] = b.split('/')
    return ipA === ipB ? 1 : netA === netB ? 0.6 : 0
  }
  return a === b ? 1 : 0
}

const yn = (b: boolean) => (b ? 'yes' : 'no')

/** Every attribute, with what it says about this browser and how it is compared. */
export function buildComponents(raw: DeviceRaw, server: ServerSeen): Component[] {
  const ua = parseUa(raw.ua)
  const long = Math.max(raw.screen.width, raw.screen.height)
  const short = Math.min(raw.screen.width, raw.screen.height)
  const family = gpuFamily(raw.webgl)
  const bucket = coreBucket(raw.cores)
  const voices = raw.voices?.length ? raw.voices : null
  const gpu = raw.gpuMath
  const browser = ua.family === 'none' || ua.family === 'other' ? 'Unknown browser' : `${ua.family[0].toUpperCase()}${ua.family.slice(1)} ${ua.majorVersion ?? ''}`.trim()
  const p = raw.prefs

  return [
    // ---- hardware ----
    {
      id: 'gpu_math',
      layer: 'hardware',
      label: 'GPU arithmetic',
      value: gpu ? `${gpu.hash} · ${gpu.count} results computed on the GPU${gpu.noisy ? ' · this browser adds noise to what pages read back' : ''}` : 'unavailable (no WebGL2)',
      key: gpu ? gpu.rows.map((r, i) => (gpu.noisy && isPixelRow(i) ? '-' : fnv(r).slice(0, 4))).join('.') : null,
      // the Device ID takes only the rows that can be cleaned of readback noise, so it is the same with and without
      hashKey: gpu ? fnv(gpu.rows.filter((_, i) => !isPixelRow(i)).join('')) : null,
      match: 'rows',
      strict: GPU_MATH_IN_DEVICE_ID,
      weight: 4,
      how: 'The page hands the graphics chip a list of sums (sin, pow, 1/√x…) and reads the answers back bit for bit. Shader maths is approximate, and every GPU family and driver rounds it its own way, so the low bits are a signature of the hardware. It is measured, not reported: hiding or faking the GPU\'s name does not change it.',
      limits: 'Identifies the GPU model and driver, not the individual chip: two of the same laptop agree. Measured bit-for-bit identical in Chrome, Firefox and Safari on one Intel Mac; other hardware is untested.',
    },
    {
      id: 'gpu_vendor',
      layer: 'hardware',
      label: 'GPU maker',
      value: raw.webgl ? `${family ?? 'hidden by this browser'} · reported as "${raw.webgl.renderer}"` : 'unavailable',
      key: family,
      match: 'exact',
      strict: false,
      weight: 1,
      how: 'Browsers describe the same graphics chip differently: Chrome names the exact model and Firefox rounds it to a similar one. They agree on who made it, so that is the part kept.',
      limits: 'A handful of possible values, and Safari hides it: it says "Apple GPU" on every Apple device, Intel Macs included. So it is compared where two browsers both answer, and left out of the Device ID.',
    },
    {
      id: 'cpu_arch',
      layer: 'hardware',
      label: 'Processor family',
      value: archName(raw.archByte) === 'x86' ? 'x86 (Intel / AMD)' : archName(raw.archByte) === 'arm' ? 'ARM (Apple silicon, Snapdragon…)' : `unrecognised (${raw.archByte})`,
      key: archName(raw.archByte),
      match: 'exact',
      strict: true,
      weight: 1,
      how: 'Infinity minus infinity is "not a number", and x86 and ARM processors write that value with a different sign bit. A page can put one into memory and look at the raw byte.',
      limits: 'One bit of information: it splits the world in two.',
    },
    {
      id: 'cores',
      layer: 'hardware',
      label: 'Processor cores',
      value: raw.cores == null ? 'not reported' : `${raw.cores} reported → "${bucket === 8 ? '8 or more' : 'fewer than 8'}"${raw.brave ? ' · ignored: Brave randomises this' : ''}`,
      key: raw.brave || bucket == null ? null : String(bucket),
      match: 'exact',
      strict: false,
      weight: 0.5,
      how: 'navigator.hardwareConcurrency. Chrome and Firefox give a count; Safari gives only 8 (eight or more) or 4 (fewer). Reducing every answer to those two makes the browsers comparable.',
      limits: 'Browsers do not count the same thing. On an Intel Mac with hyper-threading, Chrome and Firefox count 6 physical cores where Safari counts 12 logical ones, so the two land on different sides of the line. Too shaky for the Device ID.',
    },
    {
      id: 'screen_ratio',
      layer: 'hardware',
      label: 'Screen shape',
      value: `${(long / short).toFixed(2)} : 1`,
      key: (long / short).toFixed(2),
      match: 'exact',
      strict: true,
      weight: 1,
      how: 'The screen\'s width divided by its height. The ratio stays put when the page is zoomed, where the reported pixel size does not in every browser.',
      limits: 'Changes if the window moves to a different monitor. Safari Private Browsing reports the window instead of the screen.',
    },
    {
      id: 'screen_size',
      layer: 'hardware',
      label: 'Screen size',
      value: `${raw.screen.width} × ${raw.screen.height}, ${raw.screen.dpr}× pixels, ${raw.screen.colorDepth}-bit`,
      key: `${long}x${short}`,
      match: 'exact',
      strict: false,
      weight: 2,
      how: 'The size of the display in CSS pixels. Laptop panels come in many sizes, so this narrows the model down well.',
      limits: 'Page zoom changes it in Firefox, and an external monitor changes it everywhere, so it is compared but not hashed.',
    },
    {
      id: 'touch',
      layer: 'hardware',
      label: 'Touch screen',
      value: raw.maxTouchPoints > 0 ? `yes (${raw.maxTouchPoints} touch points)` : 'no',
      key: raw.maxTouchPoints > 0 ? 'touch' : 'none',
      match: 'exact',
      strict: true,
      weight: 0.5,
      how: 'Whether the device has a touch screen at all.',
      limits: 'Yes or no.',
    },
    {
      id: 'display',
      layer: 'hardware',
      label: 'Display colour',
      value: `${raw.display.gamut ?? 'unknown'} gamut, HDR ${yn(raw.display.hdr)}`,
      key: `${raw.display.gamut}|${raw.display.hdr}`,
      match: 'exact',
      strict: false,
      weight: 1,
      how: 'CSS media queries reveal whether the panel shows wide colour (P3) and high dynamic range.',
      limits: 'Follows the monitor the window is on.',
    },
    {
      id: 'audio_hw',
      layer: 'hardware',
      label: 'Audio output',
      value: raw.audio ? `${raw.audio.sampleRate} Hz, ${raw.audio.maxChannelCount} channels` : 'unavailable',
      key: raw.audio ? `${raw.audio.sampleRate}|${raw.audio.maxChannelCount}` : null,
      match: 'exact',
      strict: false,
      weight: 1,
      how: 'The sample rate and channel count of the current sound output, which the browser takes from the operating system.',
      limits: 'Plugging in headphones or a Bluetooth headset changes it.',
    },
    // ---- operating system ----
    {
      id: 'os',
      layer: 'system',
      label: 'Operating system',
      value: `${ua.os} · platform "${raw.platform}"`,
      key: ua.os,
      match: 'exact',
      strict: true,
      weight: 2,
      how: 'From the User-Agent and navigator.platform. Browsers no longer give the exact OS version there, only the family.',
      limits: 'A few values, and the easiest thing here to fake.',
    },
    {
      id: 'timezone',
      layer: 'system',
      label: 'Time zone',
      value: raw.timezone || 'not reported',
      key: raw.timezone || null,
      match: 'exact',
      strict: true,
      weight: 2,
      how: 'The system time zone, which every browser reads from the OS.',
      limits: 'Shared by everyone in the region. Firefox\'s resist-fingerprinting mode reports UTC.',
    },
    {
      id: 'fonts',
      layer: 'system',
      label: 'Installed fonts',
      value: `${raw.fonts.length} of ${DEVICE_FONTS.length} probed fonts`,
      key: raw.fonts.length ? fontBits(raw.fonts) : null,
      match: 'bits',
      strict: false,
      weight: 3,
      how: 'A page cannot list fonts, but it can measure a line of text in each one and see whether the width changes from the fallback. Which fonts exist depends on the OS version and on the applications installed.',
      limits: 'Some browsers show fewer: Safari and Brave hide fonts the user installed, and a Firefox private window hid 6 of 63 here. So one browser\'s set sits inside another\'s, and they are compared by how much of the smaller set the larger contains.',
    },
    {
      id: 'voices',
      layer: 'system',
      label: 'System voices',
      value: voices ? `${voices.length} text-to-speech voices from the OS` : 'none listed by this browser',
      key: voices ? Array.from(new Set(voices.map((v) => fnv(v).slice(0, 4)))).sort().join('.') : null,
      match: 'tokens',
      strict: false,
      weight: 2,
      how: 'The text-to-speech voices installed in the operating system, including any the user downloaded. Browsers pass the OS list through.',
      limits: 'Browsers list different amounts (on one Mac: Chrome 180, Safari 68, Firefox 53), and Chrome takes about two seconds to list any. Compared the same way as fonts, and kept out of both IDs.',
    },
    {
      id: 'language',
      layer: 'system',
      label: 'Language',
      value: raw.languages.join(', ') || 'not reported',
      key: raw.languages[0]?.toLowerCase() ?? null,
      match: 'exact',
      strict: false,
      weight: 1,
      how: 'The preferred language, which browsers take from the OS unless told otherwise.',
      limits: 'Can be set per browser.',
    },
    {
      id: 'prefs',
      layer: 'system',
      label: 'Appearance settings',
      value: `dark mode ${yn(p.dark)}, reduced motion ${yn(p.reducedMotion)}, more contrast ${yn(p.moreContrast)}, mouse ${yn(p.finePointer)}`,
      key: [p.dark, p.reducedMotion, p.moreContrast, p.forcedColors, p.finePointer, p.hover].map((b) => (b ? 1 : 0)).join(''),
      match: 'exact',
      strict: false,
      weight: 1,
      how: 'Dark mode, reduced motion, high contrast and the kind of pointer attached are OS settings that pages can read through CSS media queries.',
      limits: 'Dark mode can be overridden per browser.',
    },
    // ---- network ----
    {
      id: 'ip',
      layer: 'network',
      label: 'Public IP address',
      value: server.ip ?? 'not available (local request)',
      key: server.ip ? `${fnv(server.ip)}/${fnv(ipNetwork(server.ip))}` : null,
      shareValue: server.ip ? `${ipNetwork(server.ip)}${server.ip.includes(':') ? '::' : '.'}…` : undefined,
      match: 'ip',
      strict: false,
      weight: 5,
      how: 'Every browser on the machine reaches the internet through the same connection, so the server sees them come from the same address. In practice this is the strongest link between two browsers, and what commercial systems lean on most.',
      limits: 'Shared with everyone else on the Wi-Fi, and changed by a VPN, a different network or iCloud Private Relay. Never hashed into the Device ID, or the ID would change when you move.',
    },
    {
      id: 'network',
      layer: 'network',
      label: 'Provider and city',
      value: [server.org, server.asn ? `AS${server.asn}` : null, [server.city, server.country].filter(Boolean).join(', ')].filter(Boolean).join(' · ') || 'not looked up',
      key: server.asn || server.city ? `${server.asn ?? ''}|${server.city ?? ''}` : null,
      match: 'exact',
      strict: false,
      weight: 1,
      how: 'The internet provider and rough location the address belongs to: a softer match that survives the address itself changing.',
      limits: 'Shared by a whole neighbourhood.',
    },
    // ---- this browser only ----
    {
      id: 'browser',
      layer: 'browser',
      label: 'Browser',
      value: `${browser}${raw.brave ? ' (Brave)' : ''}`,
      key: raw.ua,
      match: 'none',
      strict: false,
      weight: 0,
      how: 'The User-Agent string.',
      limits: 'Different in every browser by definition.',
    },
    {
      id: 'canvas',
      layer: 'browser',
      label: 'Canvas rendering',
      value: raw.canvasHash ?? 'blocked',
      key: raw.canvasHash,
      match: 'none',
      strict: false,
      weight: 0,
      how: 'Text and shapes drawn to a hidden canvas, then hashed. The pixels depend on the browser\'s text renderer as much as on the hardware.',
      limits: 'Firefox, Brave and Safari\'s private mode add random noise to what a page reads back. In Firefox this hash was different in every session measured.',
    },
    {
      id: 'audio_fp',
      layer: 'browser',
      label: 'Audio processing',
      value: raw.audioHash ?? 'unavailable',
      key: raw.audioHash,
      match: 'none',
      strict: false,
      weight: 0,
      how: 'A tone run through the browser\'s audio compressor, summed and hashed. Each browser engine has its own audio code.',
      limits: 'Mostly identifies the engine and its version. Safari and Brave add noise.',
    },
    {
      id: 'webgl_params',
      layer: 'browser',
      label: 'WebGL limits',
      value: raw.webgl?.paramsHash ?? 'unavailable',
      key: raw.webgl?.paramsHash ?? null,
      match: 'none',
      strict: false,
      weight: 0,
      how: 'The renderer string plus dozens of limits (largest texture, supported extensions…), hashed.',
      limits: 'Browsers cap these differently on the same GPU: on one test machine Chrome allowed 16384-pixel textures where Firefox said 8192.',
    },
    {
      id: 'math',
      layer: 'browser',
      label: 'JavaScript maths',
      value: raw.mathHash,
      key: raw.mathHash,
      match: 'none',
      strict: false,
      weight: 0,
      how: 'Math.tan, Math.sinh and others, to the last digit. Each JavaScript engine ships its own maths library.',
      limits: 'Identifies the engine, not the device.',
    },
    {
      id: 'tls',
      layer: 'browser',
      label: 'TLS handshake (JA4)',
      value: server.ja4 ?? 'not reported by this host',
      key: server.ja4 ?? null,
      match: 'none',
      strict: false,
      weight: 0,
      how: 'How this browser opened its encrypted connection, as the hosting edge fingerprinted it.',
      limits: 'Identifies the browser\'s network stack. Chrome and current Firefox even share most of it.',
    },
  ]
}

/** The Device ID: only attributes every browser on the machine reports alike. */
export function deviceIdSource(components: Component[]): string {
  return components.filter((c) => c.strict).map((c) => `${c.id}=${(c.hashKey !== undefined ? c.hashKey : c.key) ?? '?'}`).join('\n')
}

/**
 * The Browser ID: everything stable inside this browser, device and browser attributes alike. Not the
 * network (it would change when you move) and not the voices (they arrive seconds after the rest).
 */
export function browserIdSource(components: Component[]): string {
  return components.filter((c) => c.layer !== 'network' && c.id !== 'tls' && c.id !== 'voices').map((c) => `${c.id}=${c.key ?? '?'}`).join('\n')
}

/** SHA-256 where the browser offers it (any secure page), otherwise the probe's own small hash. */
export async function shortId(source: string): Promise<string> {
  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source))
    return Array.from(new Uint8Array(digest).slice(0, 6), (b) => b.toString(16).padStart(2, '0')).join('')
  } catch {
    return fnv(source).slice(0, 12)
  }
}

export const formatId = (id: string) => id.match(/.{1,4}/g)?.join('-') ?? id

// ---- comparing two browsers ----

/** What one browser hands the other through the link: keys and short display values, no raw measurements. */
export interface Shared {
  v: 1
  browser: string
  deviceId: string
  browserId: string
  /** component id -> [key, display value] for everything that takes part in the comparison */
  c: Record<string, [string | null, string]>
}

export function toShared(components: Component[], deviceId: string, browserId: string): Shared {
  const c: Shared['c'] = {}
  for (const comp of components) if (comp.weight > 0) c[comp.id] = [comp.key, (comp.shareValue ?? comp.value).slice(0, 70)]
  return { v: 1, browser: components.find((x) => x.id === 'browser')?.value ?? 'Another browser', deviceId, browserId, c }
}

const b64url = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64url = (s: string) => atob(s.replace(/-/g, '+').replace(/_/g, '/'))

export function encodeShared(shared: Shared): string {
  return b64url(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(shared))))
}

export function decodeShared(text: string): Shared | null {
  try {
    const json = new TextDecoder().decode(Uint8Array.from(unb64url(text), (ch) => ch.charCodeAt(0)))
    const s = JSON.parse(json)
    if (s?.v !== 1 || typeof s.deviceId !== 'string' || typeof s.browserId !== 'string' || !s.c || typeof s.c !== 'object') return null
    return s as Shared
  } catch {
    return null
  }
}

export interface ComparedRow {
  id: string
  /** 0..1, or null when either browser had no usable value */
  similarity: number | null
  theirs: string | null
}

export type Verdict = 'same' | 'probable' | 'twin' | 'similar' | 'different'

export interface Comparison {
  rows: Record<string, ComparedRow>
  /** weighted agreement of the device attributes (hardware + operating system) both browsers could report, 0..1 */
  deviceScore: number
  /** how many device attributes were compared, and how many of them agreed outright */
  compared: number
  agreed: number
  sameDeviceId: boolean
  sameBrowserId: boolean
  /** 'address': same public IP. 'near': same network block, or same provider and city. */
  network: 'address' | 'near' | 'different' | 'unknown'
  verdict: Verdict
}

/** Device agreement at or above this counts as the same model and setup. */
export const SAME_DEVICE_SCORE = 0.9
/** With the Device ID equal, the hard attributes already agree, so the softer ones only need to mostly agree. */
export const SAME_ID_SCORE = 0.75
/** Below this, the two are different machines. */
export const SIMILAR_DEVICE_SCORE = 0.7

export function compare(mine: Component[], mineIds: { deviceId: string; browserId: string }, theirs: Shared): Comparison {
  const rows: Comparison['rows'] = {}
  let got = 0
  let of = 0
  let compared = 0
  let agreed = 0
  for (const comp of mine) {
    if (!comp.weight) continue
    const other = theirs.c[comp.id]
    const sim = comp.key !== null && other?.[0] != null ? similarity(comp.match, comp.key, other[0]) : null
    rows[comp.id] = { id: comp.id, similarity: sim, theirs: other?.[1] ?? null }
    if (sim === null || comp.layer === 'network') continue
    got += sim * comp.weight
    of += comp.weight
    compared++
    if (sim === 1) agreed++
  }
  const deviceScore = of ? got / of : 0
  const ip = rows.ip?.similarity ?? null
  const provider = rows.network?.similarity ?? null
  const network: Comparison['network'] =
    ip === 1 ? 'address' : (ip ?? 0) > 0 || provider === 1 ? 'near' : ip === null && provider === null ? 'unknown' : 'different'
  const sameDeviceId = mineIds.deviceId === theirs.deviceId
  // Device attributes alone say "the same model, set up the same way". It takes the network as well to say "this one".
  const verdict: Verdict =
    deviceScore >= SAME_DEVICE_SCORE || (sameDeviceId && deviceScore >= SAME_ID_SCORE)
      ? network === 'address'
        ? 'same'
        : network === 'near'
          ? 'probable'
          : 'twin'
      : deviceScore >= SIMILAR_DEVICE_SCORE
        ? 'similar'
        : 'different'
  return {
    rows,
    deviceScore,
    compared,
    agreed,
    sameDeviceId,
    sameBrowserId: mineIds.browserId === theirs.browserId,
    network,
    verdict,
  }
}

export const VERDICTS: Record<Verdict, { title: string; tone: 'pass' | 'warn' | 'fail'; text: string }> = {
  same: {
    title: 'Same device',
    tone: 'pass',
    text: 'The hardware and system setup match, and both browsers came from the same public address. The only other explanation is an identical machine, set up the same way, on the same network.',
  },
  probable: {
    title: 'Probably the same device',
    tone: 'pass',
    text: 'The hardware and system setup match and the two connections are close (the same network block, or the same provider and city) but not the same address. That happens when one browser connects over IPv6 and the other over IPv4, or when one of them uses a VPN or a relay.',
  },
  twin: {
    title: 'Same kind of device',
    tone: 'warn',
    text: 'The hardware and system setup match, but the two visits came from different networks. Either this is the same machine on another connection, or a second machine of the same model. These measurements alone cannot tell the two apart.',
  },
  similar: {
    title: 'Similar device',
    tone: 'warn',
    text: 'A lot matches, but not enough to call it the same machine. Either a browser here is hiding or randomising part of its answers, or this is a different machine of a similar kind.',
  },
  different: {
    title: 'Different device',
    tone: 'fail',
    text: 'Too much differs in the hardware and system setup for these to be the same machine.',
  },
}

/** The verdict in a sentence or two. */
export function verdictText(c: Comparison): string {
  if (c.verdict === 'twin' && c.network === 'unknown')
    return 'The hardware and system setup match. The server saw no public address for one of the visits (as on localhost), so the network could not confirm that it is this machine and not a second one of the same model.'
  return VERDICTS[c.verdict].text
}
