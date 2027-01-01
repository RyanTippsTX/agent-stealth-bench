/** Shapes of the jsonb payloads stored in run_events (shared by the probe, the server and the analysis). */
import type { AgentNetwork } from './agent-ranges'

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
  /**
   * The address checked against the lists AI vendors publish for their own agents. Page requests only;
   * absent for a private address and in requests captured before this existed.
   */
  agentNetwork?: AgentNetwork | null
  source: 'page' | 'pixel' | 'event' | 'submit' | 'complete'
  /**
   * The visit id in the cookie the task page set for this run, when the request carried one; null when
   * it carried none. On a page request it is the id of an earlier visit by the same browser. Absent in
   * requests captured before the page set a cookie.
   */
  visitCookie?: string | null
}

export interface IpIntel {
  ok: boolean
  error?: string
  provider: string
  isDatacenter?: boolean
  /** True when a network name supplied the hint instead of an explicit provider classification. */
  hostingInferred?: boolean
  isVpn?: boolean
  vpnInferred?: boolean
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

/** Older recordings stored the classification method in their provider label. */
export function hostingInferred(intel: IpIntel) {
  return intel.hostingInferred ?? /hosting inferred/i.test(intel.provider)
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
  /**
   * The original console trap (a getter on an Error's `stack`). Chrome 138 stopped running getters while
   * previewing console arguments, so it can no longer fire there; only runs recorded before `cdp` have it.
   */
  cdpStackTrap?: boolean
  /**
   * Side effects of the console serialising an Error, which only happens while a DevTools-protocol client
   * has Runtime enabled: how often Error.prepareStackTrace ran, and how often an Error subclass's `name`
   * getter was read (once on its own in Chrome, more when something is listening).
   */
  cdp?: { prepareStackTrace: number; nameReads: number }
  nativeTamper: string[]
  iframe: { webdriver: boolean | null; ua: string; hasWindowChrome: boolean; error?: string } | null
  worker: { ua: string; hardwareConcurrency: number | null; languages: string[]; platform: string; timezone?: string; error?: string } | null
  /** which JavaScript engine this really is, from things a User-Agent override doesn't change */
  engine?: { evalLength: number; errorLineNumber: boolean; errorLine: boolean; stackTraceLimit: boolean }
  /** canPlayType() answers for the patent-encumbered codecs that Google Chrome ships and plain Chromium builds don't */
  codecs?: { h264: string; aac: string }
  /** media devices by kind (labels need a permission, counts don't); null when the API is missing or blocked */
  mediaDevices?: { audioinput: number; audiooutput: number; videoinput: number } | null
  /** how the document itself arrived, from the browser's navigation timing entry */
  nav?: { nextHopProtocol: string; transferSize: number; type: string } | null
  /** the page was served over https (protocol checks mean nothing on plain-http localhost) */
  https?: boolean
  /** the browser's clock when the probe ran (ms since epoch) */
  collectedAt?: number
  canvasHash: string | null
  audioHash: string | null
  webglHash: string | null
  /** hash of float results computed on the GPU itself (see probe/gpu.ts); null when WebGL2 is unavailable */
  gpuMath?: string | null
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
  /**
   * True when the click came from the keyboard: Enter or Space on a control, or Enter in a form field
   * (browsers click the form's button for you). Such a click has no pointer position.
   */
  keyboard?: boolean
}

/** One press of a pointer button: pointerdown to the matching pointerup. */
export interface PressRecord {
  t: number
  pointerType: string
  /** PointerEvent.pressure at pointerdown; a real mouse button always reports 0.5 */
  pressure: number
  buttons: number
  /** ms from pointerdown to pointerup; null if the release was never seen */
  holdMs: number | null
}

/** One press of the Finish button. */
export interface HoldAttempt {
  /** ms after page start when the press began */
  t: number
  /**
   * What pressed it: a pointer (mouse, finger, pen), a key (Space or Enter), or `click` for a click that
   * arrived with no press before it, as a scripted click() and some assistive technology produce.
   */
  by: 'pointer' | 'key' | 'click'
  pointerType?: string
  /** how long it was held, in ms; 0 for a bare click */
  ms: number
  /** it was held for as long as the button asks */
  full: boolean
}

export interface HoldData {
  /** how long the button asked to be held, in ms */
  needMs: number
  attempts: HoldAttempt[]
  /** the task was finished without a full hold, after the button gave up asking */
  gaveUp: boolean
}

/** One go at the slider: a drag from press to release, or a run of arrow keys. */
export interface SlideAttempt {
  /** ms after page start when it began */
  t: number
  /** a pointer (mouse, finger, pen) dragging the handle, or the arrow keys moving it */
  by: 'pointer' | 'key'
  pointerType?: string
  /** from the press to the release, in ms (for keys, from the first to the last) */
  ms: number
  /** the furthest the handle got, as a percentage of the track */
  reached: number
  /** it was let go at the end of the track */
  full: boolean
  /** pointer-move events during the drag (for keys, key presses) */
  moves: number
  /** the drag's path: [ms since the press, px right of where it was pressed, px below it], sampled */
  points: [number, number, number][]
}

export interface SlideData {
  attempts: SlideAttempt[]
  /** the handle is at the end of the track */
  done: boolean
}

/** An empty voice list means something only once the browser has had this long to fill it. */
export const VOICES_SETTLE_MS = 4000

/**
 * The browser's text-to-speech voices, read whenever a snapshot is taken. They are part of the environment,
 * not of behavior, but browsers list them late (Chrome: about 1.5 s after load), so they travel with the
 * snapshots instead of the load-time fingerprint.
 */
export interface VoiceReading {
  total: number
  /** voices the operating system provides (localService), as opposed to a browser's cloud voices */
  local: number
  /** the first 40 system voice names */
  names: string[]
  /** ms after page start when the list last changed; null if it never did */
  changedAt: number | null
  /** ms after page start when the list was read, when that was later than the snapshot it is shown with */
  readAt?: number
}

/**
 * Whether a snapshot's voices reading can be judged: it lists system voices, the browser has had the
 * settle time to list them, or the browser has no speech synthesis to ask.
 */
export function voicesSettled(b: { voices?: VoiceReading | null; elapsedMs: number }): boolean {
  const v = b.voices
  if (!v) return v === null
  return v.local > 0 || (v.readAt ?? b.elapsedMs) >= VOICES_SETTLE_MS
}

export interface BehaviorData {
  elapsedMs: number
  /** the page's last word: sent with the submission, after it, or as the page unloaded */
  final: boolean
  mouse: { moves: number; untrustedMoves: number; points: [number, number, number][] }
  clicks: ClickRecord[]
  /**
   * Every key event on the page. `other` marks one that is not part of typing the phrase: a key pressed
   * outside the phrase's box, or with Ctrl, Cmd or Alt held. Typing is judged from the rest.
   */
  keys: { t: number; type: 'down' | 'up'; isTrusted: boolean; kind: 'char' | 'control'; other?: true }[]
  /** input events in the phrase's box */
  inputs: { t: number; inputType: string; isTrusted: boolean; hadKeydownWithin50ms: boolean }[]
  /** pastes into the phrase's box */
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
  /** pointer button presses with their pressure and hold time (absent in runs recorded before this existed) */
  presses?: PressRecord[]
  /** ms each character key was held while typing the phrase, keydown to keyup. Which key is never recorded. */
  keyHolds?: number[]
  /** every press of the Finish button (absent in runs recorded before it asked for a hold) */
  hold?: HoldData
  /** every go at the slider (absent in runs recorded before the step existed) */
  slide?: SlideData
  /** agent UI the page saw injected into its DOM while it was open, e.g. "Claude in Chrome: #claude-agent-glow-border" */
  agentUi?: string[]
  /** null when the browser has no speech synthesis (absent in runs recorded before this existed) */
  voices?: VoiceReading | null
}

/**
 * What public STUN servers told the browser about its own address (probe/webrtc.ts): the address its
 * UDP traffic leaves from, which a web proxy usually does not carry.
 */
export interface WebRtcData {
  /** the browser has RTCPeerConnection at all */
  supported: boolean
  /** the public addresses the STUN servers reported for this browser (server-reflexive candidates) */
  srflx: string[]
  /** ICE candidates gathered, by type. Local (host) addresses are counted, never stored. */
  candidates: { host: number; srflx: number; relay: number; other: number }
  /**
   * Why the probe stopped: a STUN answer came ('answered'), gathering finished ('complete'), nothing
   * came in time ('timeout'), the browser threw ('error'), or there is no WebRTC ('unsupported').
   */
  ended: 'answered' | 'complete' | 'timeout' | 'error' | 'unsupported'
  error?: string
  ms: number
}

/** A WebRTC reading as stored: the page's report plus what the server adds when it arrives. */
export interface WebRtcEvent extends WebRtcData {
  /** the request that delivered the reading */
  _req?: ServerRequestData
  /**
   * Whose network the STUN-reported address is on. Looked up only when that address differs from the
   * one the request came from, so the two networks can be named and compared.
   */
  _intel?: (IpIntel & { ip: string }) | null
}

export interface CompletionData {
  method: 'js' | 'form_post' | 'get'
  behavior?: BehaviorData
  request?: ServerRequestData
}
