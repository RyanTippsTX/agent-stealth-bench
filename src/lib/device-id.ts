/**
 * The /fingerprint experiment compares two browser snapshots. Each short hash summarises
 * a different set of readings. Neither a matching hash nor a high overlap establishes identity.
 * The browser measures the inputs in probe/device.ts.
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
  { key: 'hardware', title: 'Hardware', blurb: 'Browser reports about the processor, graphics, display and audio. Drivers and browser settings can change the answers.' },
  { key: 'system', title: 'Operating system', blurb: 'Time zone, fonts, voices and preferences can overlap across browsers and across devices.' },
  { key: 'network', title: 'Network', blurb: 'The server sees the connection used for this visit. The comparison link includes only the network number from this section, when available.' },
  { key: 'browser', title: 'Browser details', blurb: 'These readings can vary across browsers, versions and sessions. They do not contribute to the overlap calculation.' },
]

type MatchKind = 'exact' | 'bits' | 'tokens' | 'rows' | 'none'

export interface Component {
  id: string
  layer: Layer
  label: string
  /** shown to the reader */
  value: string
  /** normalised form used for hashing and matching; null when this browser doesn't give a usable answer */
  key: string | null
  match: MatchKind
  /** included in the setup hash */
  strict: boolean
  /** a narrower input for the setup hash, if needed */
  hashKey?: string | null
  /** shown in place of the value in a comparison link */
  shareValue?: string
  /** relative weight for hardware and system readings, 0 to leave a value out of the link */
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

export function similarity(kind: MatchKind, a: string, b: string): number {
  if (kind === 'bits') return bitContainment(a, b)
  if (kind === 'tokens') return tokenContainment(a, b)
  if (kind === 'rows') {
    // Easy sums come out the same on every GPU, so partial agreement is the normal state between two
    // different chips and counts for nothing. Only (near-)total agreement is evidence.
    const agree = rowAgreement(a, b)
    return agree === 1 ? 1 : agree >= 0.95 ? 0.5 : 0
  }
  return a === b ? 1 : 0
}

const yn = (b: boolean) => (b ? 'yes' : 'no')

/** Every attribute, with what it says about this browser and how it is compared. */
export function buildComponents(raw: DeviceRaw, server: ServerSeen): Component[] {
  const ua = parseUa(raw.ua)
  const long = Math.max(raw.screen.width, raw.screen.height)
  const short = Math.min(raw.screen.width, raw.screen.height)
  const shape = short > 0 ? (long / short).toFixed(2) : null
  const size = short > 0 ? `${long}x${short}` : null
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
      value: gpu ? `${gpu.hash} · ${gpu.count} results computed on the GPU${gpu.noisy ? ' · readback varied' : ''}` : 'unavailable (no WebGL2)',
      key: gpu ? gpu.rows.map((r, i) => (gpu.noisy && isPixelRow(i) ? '-' : fnv(r).slice(0, 4))).join('.') : null,
      // Exclude rows most sensitive to readback noise from the setup hash.
      hashKey: gpu ? fnv(gpu.rows.filter((_, i) => !isPixelRow(i)).join('')) : null,
      match: 'rows',
      strict: true,
      weight: 4,
      how: 'A small graphics program calculates values such as sine and square roots. Rounding can vary by graphics chip, driver and browser. The demo compares groups of results.',
      limits: 'Different chips can give the same answers. The comparison skips groups affected by readback noise when detected.',
    },
    {
      id: 'gpu_vendor',
      layer: 'hardware',
      label: 'GPU maker',
      value: raw.webgl ? `${family ?? 'unknown vendor'} · reported as "${raw.webgl.renderer}"` : 'unavailable',
      key: family,
      shareValue: family ?? 'unavailable',
      match: 'exact',
      strict: false,
      weight: 1,
      how: 'The demo groups WebGL renderer names by graphics vendor when it can recognise one.',
      limits: 'Many devices share a vendor. A generic label such as “Apple GPU” can hide which chip is in use.',
    },
    {
      id: 'cpu_arch',
      layer: 'hardware',
      label: 'Processor family',
      value: archName(raw.archByte) === 'x86' ? 'x86 (Intel / AMD)' : archName(raw.archByte) === 'arm' ? 'ARM (Apple silicon, Snapdragon…)' : `unrecognised (${raw.archByte})`,
      key: [127, 255].includes(raw.archByte) ? archName(raw.archByte) : null,
      match: 'exact',
      strict: true,
      weight: 1,
      how: 'The demo uses a bit from a floating-point calculation as a clue to the processor family.',
      limits: 'Browser engines can choose how to represent the result. This is a rough hint.',
    },
    {
      id: 'cores',
      layer: 'hardware',
      label: 'Processor cores',
      value: raw.cores == null ? 'not reported' : `${raw.cores} reported → "${bucket === 8 ? '8 or more' : 'fewer than 8'}"${raw.brave ? ' · skipped in Brave' : ''}`,
      key: raw.brave || bucket == null ? null : String(bucket),
      shareValue: raw.brave || bucket == null ? 'unavailable' : bucket === 8 ? '8 or more' : 'fewer than 8',
      match: 'exact',
      strict: false,
      weight: 0.5,
      how: 'The browser reports a processor count through navigator.hardwareConcurrency. The demo groups answers into fewer than eight or eight and above.',
      limits: 'Browser limits and virtual machines can change this count. The comparison skips it when Brave is detected.',
    },
    {
      id: 'screen_ratio',
      layer: 'hardware',
      label: 'Screen shape',
      value: shape ? `${shape} : 1` : 'unavailable',
      key: shape,
      match: 'exact',
      strict: true,
      weight: 1,
      how: 'The longer reported screen dimension divided by the shorter one gives an aspect ratio rounded to two decimals.',
      limits: 'Many displays share a shape. Moving the window to another display or using a private mode can change the reading.',
    },
    {
      id: 'screen_size',
      layer: 'hardware',
      label: 'Screen size',
      value: `${raw.screen.width} × ${raw.screen.height}, ${raw.screen.dpr}× pixels, ${raw.screen.colorDepth}-bit`,
      key: size,
      shareValue: size ?? 'unavailable',
      match: 'exact',
      strict: false,
      weight: 2,
      how: 'The page reads the reported screen dimensions in CSS pixels and compares them in landscape order.',
      limits: 'Zoom, scaling or another monitor can change these dimensions.',
    },
    {
      id: 'touch',
      layer: 'hardware',
      label: 'Touch screen',
      value: raw.maxTouchPoints > 0 ? `yes (${raw.maxTouchPoints} touch points)` : 'no',
      key: raw.maxTouchPoints > 0 ? 'touch' : 'none',
      shareValue: yn(raw.maxTouchPoints > 0),
      match: 'exact',
      strict: true,
      weight: 0.5,
      how: 'The demo checks whether the browser reports any touch points.',
      limits: 'This coarse reading can also reflect an attached display or an emulated device.',
    },
    {
      id: 'display',
      layer: 'hardware',
      label: 'Display colour',
      value: `${raw.display.gamut ?? 'unknown'} gamut, HDR ${yn(raw.display.hdr)}`,
      key: raw.display.gamut ? `${raw.display.gamut}|${raw.display.hdr}` : null,
      match: 'exact',
      strict: false,
      weight: 1,
      how: 'CSS media queries report a colour range and whether high dynamic range is available.',
      limits: 'These answers depend on the browser and the active display.',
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
      how: 'An audio context reports a sample rate and maximum channel count. This test plays no sound.',
      limits: 'Headphones and Bluetooth speakers can change these readings.',
    },
    // ---- operating system ----
    {
      id: 'os',
      layer: 'system',
      label: 'Operating system',
      value: `${ua.os} · platform "${raw.platform}"`,
      key: ua.os === 'other' ? null : ua.os,
      shareValue: ua.os,
      match: 'exact',
      strict: true,
      weight: 2,
      how: 'The demo estimates an operating system family from the browser’s User-Agent string and shows the reported platform alongside it.',
      limits: 'Browser settings and compatibility modes can change these labels.',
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
      how: 'The browser supplies a time zone name using its internationalisation settings.',
      limits: 'A whole region can share one time zone. Privacy settings can also return UTC.',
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
      how: 'The page tries a fixed list of fonts and checks whether text widths change. The link carries a compact list of which ones appear available.',
      limits: 'Privacy settings can hide fonts. Two lists count as a full match when the smaller one is contained in the larger one.',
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
      how: 'The browser lists local text-to-speech voices. The comparison uses short hashes of their names and checks how much of the smaller list appears in the larger one.',
      limits: 'Voices can take a few seconds to appear. Browser versions can show different subsets, and different names can share a short hash.',
    },
    {
      id: 'language',
      layer: 'system',
      label: 'Language',
      value: raw.languages.join(', ') || 'not reported',
      key: raw.languages[0]?.toLowerCase() ?? null,
      shareValue: raw.languages[0] || 'not reported',
      match: 'exact',
      strict: false,
      weight: 1,
      how: 'The comparison uses the first language the browser reports.',
      limits: 'People can change language settings separately in each browser.',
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
      how: 'CSS media queries report preferences such as dark mode, reduced motion and contrast, along with pointer and hover support.',
      limits: 'These preferences can differ across browsers. Some reflect accessibility settings and can be sensitive.',
    },
    // ---- network ----
    {
      id: 'ip',
      layer: 'network',
      label: 'Public IP address',
      value: server.ip ?? 'not available (local request)',
      key: null,
      match: 'none',
      strict: false,
      weight: 0,
      how: 'The server sees the address used for this request. This demo leaves the address and its prefix out of new comparison links and both hashes.',
      limits: 'Many devices can share an address. A VPN, a relay or simply switching networks can change it.',
    },
    {
      id: 'network',
      layer: 'network',
      label: 'Network provider',
      value: [server.org, server.asn ? `AS${server.asn}` : null, [server.city, server.country].filter(Boolean).join(', ')].filter(Boolean).join(' · ') || 'not looked up',
      key: server.asn ? String(server.asn) : null,
      shareValue: server.asn ? `AS${server.asn}` : 'unavailable',
      match: 'exact',
      strict: false,
      weight: 1,
      how: 'An autonomous system number (ASN) describes a network. Only the number is compared. It has no effect on the hardware and system overlap.',
      limits: 'A single network can serve many households and cities. The provider and location estimates may be inaccurate.',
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
      how: 'The page reads a browser family and version from the User-Agent string.',
      limits: 'Browsers can share a User-Agent or change it for compatibility.',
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
      how: 'The page draws text and shapes on a hidden canvas and hashes the pixels.',
      limits: 'Fonts, graphics drivers and privacy settings can change the output between visits.',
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
      how: 'An offline audio processor renders a short test signal. The demo hashes a summary of the output.',
      limits: 'Browser engines can share audio code. Some browsers add noise to the output.',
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
      how: 'The demo hashes the WebGL renderer name and reported graphics capabilities.',
      limits: 'Drivers and browsers can impose different limits on the same graphics chip.',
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
      how: 'The page uses several JavaScript maths functions and hashes their results.',
      limits: 'Many browsers use the same engine and may return identical answers.',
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
      how: 'The hosting service may provide a summary of how the encrypted connection started.',
      limits: 'Browsers and network intermediaries can share a TLS profile. The demo excludes this reading from both hashes.',
    },
  ]
}

/** A coarse setup hash from selected hardware and system readings. */
export function deviceIdSource(components: Component[]): string {
  return components.filter((c) => c.strict).map((c) => `${c.id}=${(c.hashKey !== undefined ? c.hashKey : c.key) ?? '?'}`).join('\n')
}

/** A broader browser hash. Exclude network, TLS and voices that can arrive after the other readings. */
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

/** Public to anyone with the link. Several keys and labels contain sensitive settings in plain text. */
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
  // Fragments can be edited or forged. Reject malformed fields before using them in the comparison or UI.
  if (!text || text.length > 32_768) return null
  try {
    const json = new TextDecoder().decode(Uint8Array.from(unb64url(text), (ch) => ch.charCodeAt(0)))
    const s = JSON.parse(json)
    const validHash = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{12}$/.test(value)
    if (s?.v !== 1 || !validHash(s.deviceId) || !validHash(s.browserId) || typeof s.browser !== 'string' || s.browser.length > 80) return null
    if (!s.c || typeof s.c !== 'object' || Array.isArray(s.c)) return null
    for (const row of Object.values(s.c)) {
      if (!Array.isArray(row) || row.length !== 2 || (row[0] !== null && typeof row[0] !== 'string') || typeof row[1] !== 'string') return null
    }
    // Older links also held address keys and an ASN|city pair. Use only the network number.
    delete s.c.ip
    const network = s.c.network?.[0]
    if (network?.includes('|')) {
      const asn = network.split('|')[0]
      s.c.network = asn ? [asn, `AS${asn}`] : [null, 'unavailable']
    }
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

export type Verdict = 'high' | 'partial' | 'low' | 'insufficient'

export interface Comparison {
  rows: Record<string, ComparedRow>
  /** Weighted overlap of hardware and system readings both browsers supplied, 0..1. */
  deviceScore: number
  compared: number
  agreed: number
  sameDeviceId: boolean
  sameBrowserId: boolean
  network: 'matches' | 'differs' | 'unknown'
  verdict: Verdict
}

// Descriptive bands for this experiment. These cutoffs have no statistical interpretation.
export const MIN_READINGS = 4
export const HIGH_OVERLAP = 0.9
export const PARTIAL_OVERLAP = 0.7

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
  const provider = rows.network?.similarity
  // Matching hashes and network numbers are context only. They cannot establish identity or boost the overlap.
  return {
    rows,
    deviceScore,
    compared,
    agreed,
    sameDeviceId: mineIds.deviceId === theirs.deviceId,
    sameBrowserId: mineIds.browserId === theirs.browserId,
    network: provider == null ? 'unknown' : provider === 1 ? 'matches' : 'differs',
    verdict: compared < MIN_READINGS ? 'insufficient' : deviceScore >= HIGH_OVERLAP ? 'high' : deviceScore >= PARTIAL_OVERLAP ? 'partial' : 'low',
  }
}

export const VERDICTS: Record<Verdict, { title: string; text: string }> = {
  high: {
    title: 'High overlap',
    text: 'Most of the weighted readings agree. Many devices can share hardware, settings and a network. Even a perfect overlap cannot establish which device or person produced these readings.',
  },
  partial: {
    title: 'Partial overlap',
    text: 'Some readings line up and others differ. A browser update, a different display or privacy settings could explain the differences.',
  },
  low: {
    title: 'Low overlap',
    text: 'Several readings differ. The same device can report different values after a change of browser, settings or hardware.',
  },
  insufficient: {
    title: 'Too little to compare',
    text: `Fewer than ${MIN_READINGS} hardware and system readings were available in both snapshots. The individual readings are shown below.`,
  },
}
