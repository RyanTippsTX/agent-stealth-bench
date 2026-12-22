/**
 * JA4 TLS fingerprints: parsing, and which browser family a handshake can belong to.
 *
 * A JA4 looks like `t13d1517h2_8daaf6152771_cb7bf5808d99`:
 *   t13d1517h2    transport (t = TCP, q = QUIC), TLS version, SNI, cipher count, extension count, first ALPN
 *   8daaf6152771  hash of the sorted cipher list
 *   cb7bf5808d99  hash of the sorted extensions plus the signature algorithms
 *
 * Only the cipher hash is stable enough to key on: the extension count and hash move with browser
 * version, feature flags and session resumption. The values below were measured against this app's own
 * Vercel deployment in December 2026 unless marked as reported.
 */
export interface Ja4 {
  raw: string
  transport: string
  tlsVersion: string
  ciphers: number
  extensions: number
  alpn: string
  cipherHash: string
  extensionHash: string
}

export function parseJa4(value: string | null | undefined): Ja4 | null {
  const m = /^([tqd])([0-9a-z]{2})([di])(\d{2})(\d{2})([0-9a-z]{2})_([0-9a-f]{12})_([0-9a-f]{12})$/i.exec((value ?? '').trim())
  if (!m) return null
  return {
    raw: m[0].toLowerCase(),
    transport: m[1].toLowerCase(),
    tlsVersion: m[2],
    ciphers: Number(m[4]),
    extensions: Number(m[5]),
    alpn: m[6].toLowerCase(),
    cipherHash: m[7].toLowerCase(),
    extensionHash: m[8].toLowerCase(),
  }
}

export type BrowserFamily = 'chromium' | 'firefox' | 'safari'

interface TlsStack {
  label: string
  /** browser families whose real handshake has this cipher list */
  families: BrowserFamily[]
}

/**
 * Cipher-list hashes of real browser TLS stacks.
 * Chrome 159 and Firefox 160 produce the same one: Firefox's list now sorts to the same set as Chrome's,
 * so a JA4 cannot tell those two apart (older references give Firefox its own hash, kept below).
 */
const BROWSER_STACKS: Record<string, TlsStack> = {
  '8daaf6152771': { label: 'Chrome, Edge, Brave or Firefox', families: ['chromium', 'firefox'] }, // measured: Chrome 159, Firefox 160
  '5b57614c22b0': { label: 'Firefox (older cipher list)', families: ['firefox'] }, // reported: Firefox up to 144
  a09f3c656075: { label: "Safari (Apple's network stack)", families: ['safari'] }, // measured: CFNetwork on macOS 26
}

/** Cipher-list hashes of common non-browser clients. They change with the client and TLS library version. */
const LIBRARY_STACKS: Record<string, string> = {
  '0d8feac7bc37': 'curl (macOS)', // measured: curl 8.7.1, LibreSSL
  b262b3658495: 'Node.js', // measured: Node 26 fetch
  '10ed599f3404': 'Python (LibreSSL)', // measured: system Python 3 urllib
  e8f1e7e78f70: 'curl (OpenSSL)', // reported
  ab0a1bf427ad: 'Python requests / httpx', // reported
  a33745022dd6: 'Node.js', // reported: Node 20
  cbb2034c60b8: 'Go net/http', // reported
}

export interface Ja4Reading {
  ja4: Ja4
  /** what the handshake belongs to, in words */
  label: string
  /** browser families this handshake is genuine for; empty when it is not a known browser's */
  families: BrowserFamily[]
  /** a known HTTP library */
  library: boolean
  /** every current browser offers TLS 1.3 and HTTP/2; a handshake without them is not one */
  browserShaped: boolean
}

export function readJa4(value: string | null | undefined): Ja4Reading | null {
  const ja4 = parseJa4(value)
  if (!ja4) return null
  // Over QUIC only the three TLS 1.3 ciphers exist, so every client hashes alike: it says "speaks HTTP/3", nothing more.
  if (ja4.transport === 'q') return { ja4, label: 'HTTP/3 (QUIC) client', families: ['chromium', 'firefox', 'safari'], library: false, browserShaped: true }
  const browserShaped = ja4.tlsVersion === '13' && ja4.alpn === 'h2'
  const stack = BROWSER_STACKS[ja4.cipherHash]
  if (stack) return { ja4, label: stack.label, families: stack.families, library: false, browserShaped }
  const lib = LIBRARY_STACKS[ja4.cipherHash]
  if (lib) return { ja4, label: lib, families: [], library: true, browserShaped }
  return { ja4, label: 'an unrecognised TLS client', families: [], library: false, browserShaped }
}
