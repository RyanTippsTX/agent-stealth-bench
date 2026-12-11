/** Shapes of the jsonb payloads stored in run_events (shared by the probe, the server and the analysis). */

export interface ServerRequestData {
  path: string
  method: string
  /** lowercase header name -> value; cookies/authorization redacted */
  headers: Record<string, string>
  /** header names in the order the runtime exposed them (may be normalized by the platform) */
  headerOrder: string[]
  ip: string | null
  geo: { country?: string; region?: string; city?: string; timezone?: string; latitude?: string; longitude?: string }
  tls: { ja4?: string; ja3?: string; [k: string]: string | undefined }
  ipIntel: IpIntel | null
  source: 'page' | 'pixel' | 'event' | 'submit' | 'complete'
}

export interface IpIntel {
  ok: boolean
  error?: string
  provider: string
  isDatacenter?: boolean
  isVpn?: boolean
  isProxy?: boolean
  isTor?: boolean
  isAbuser?: boolean
  isMobile?: boolean
  isCrawler?: boolean | string
  asn?: number
  asnOrg?: string
  asnType?: string
  company?: string
  companyType?: string
  datacenter?: string
  country?: string
  countryCode?: string
  city?: string
  timezone?: string
}

export interface FingerprintData {
  ua: string
  uaData: {
    brands: { brand: string; version: string }[]
    mobile: boolean
    platform: string
    highEntropy?: Record<string, unknown> | null
  } | null
  platform: string
  vendor: string
  language: string
  languages: string[]
  webdriver: boolean | null
  webdriverDescriptor: 'prototype-native' | 'own-property' | 'patched-getter' | 'missing'
  pluginsLength: number
  mimeTypesLength: number
  pdfViewerEnabled: boolean | null
  hasWindowChrome: boolean
  chromeKeys: string[]
  notificationPermission: string | null
  permissionsNotifications: string | null
  webgl: {
    vendor?: string
    renderer?: string
    unmaskedVendor?: string
    unmaskedRenderer?: string
    version?: string
    error?: string
  } | null
  screen: { width: number; height: number; availWidth: number; availHeight: number; colorDepth: number }
  window: { innerWidth: number; innerHeight: number; outerWidth: number; outerHeight: number; screenX: number; screenY: number }
  devicePixelRatio: number
  hardwareConcurrency: number | null
  deviceMemory: number | null
  timezone: string
  timezoneOffset: number
  maxTouchPoints: number
  pointerFine: boolean
  pointerCoarse: boolean
  hover: boolean
  automationGlobals: string[]
  cdpStackTrap: boolean
  nativeTamper: string[]
  iframe: { webdriver: boolean | null; ua: string; hasWindowChrome: boolean; error?: string } | null
  worker: { ua: string; hardwareConcurrency: number | null; languages: string[]; platform: string; error?: string } | null
  canvasHash: string | null
  audioHash: string | null
  webglHash: string | null
  fonts: string[]
  fontsProbed: number
  cookieEnabled: boolean
  doNotTrack: string | null
  connection: { effectiveType?: string; rtt?: number; downlink?: number } | null
  historyLength: number
  visibilityAtLoad: string
  hasFocusAtLoad: boolean
  errors: string[]
  durationMs: number
}

export interface ClickRecord {
  t: number
  x: number
  y: number
  isTrusted: boolean
  target: string
  /** offset of the click from the target element's center, px */
  dx: number | null
  dy: number | null
  w: number | null
  h: number | null
  /** mousemove events in the 1s before the click */
  movesBefore: number
  pointerType: string | null
}

export interface BehaviorData {
  elapsedMs: number
  final: boolean
  mouse: { moves: number; untrustedMoves: number; points: [number, number, number][] }
  clicks: ClickRecord[]
  keys: { t: number; type: 'down' | 'up'; isTrusted: boolean; kind: 'char' | 'control' }[]
  inputs: { t: number; inputType: string; isTrusted: boolean; hadKeydownWithin50ms: boolean }[]
  pastes: number
  scroll: {
    events: number
    wheel: number
    touchMoves: number
    keyScrolls: number
    maxY: number
    docHeight: number
    bigJumps: number
    samples: [number, number][]
  }
  focus: { focus: number; blur: number; visibility: { t: number; state: string }[] }
  untrusted: Record<string, number>
  pointerTypes: Record<string, number>
  firstInteractionAt: number | null
  footerSeenAt: number | null
  submitAt: number | null
}

export interface CompletionData {
  method: 'js' | 'form_post' | 'get'
  behavior?: BehaviorData
  request?: ServerRequestData
}
