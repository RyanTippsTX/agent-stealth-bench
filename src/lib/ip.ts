/** IP address arithmetic shared by the server and the signal analysis. No lookups, no network. */

/** An address as a number plus its family's bit width; null when it is not an IP address. */
export function parseIp(ip: string): { bits: 32 | 128; value: bigint } | null {
  const s = ip.trim().toLowerCase()
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s)
  if (v4) {
    const parts = v4.slice(1).map(Number)
    if (parts.some((p) => p > 255)) return null
    return { bits: 32, value: parts.reduce((acc, p) => (acc << 8n) | BigInt(p), 0n) }
  }
  if (!s.includes(':') || !/^[0-9a-f:.]+$/.test(s)) return null
  // an IPv4 tail (::ffff:1.2.3.4) becomes its two groups
  let text = s
  const tail = /(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text)
  if (tail) {
    const p = tail.slice(1).map(Number)
    if (p.some((x) => x > 255)) return null
    text = text.slice(0, tail.index) + ((p[0] << 8) | p[1]).toString(16) + ':' + ((p[2] << 8) | p[3]).toString(16)
  }
  const halves = text.split('::')
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(':') : []
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const fill = 8 - head.length - rest.length
  if (halves.length === 2 ? fill < 1 : fill !== 0) return null
  const groups = [...head, ...Array(halves.length === 2 ? fill : 0).fill('0'), ...rest]
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null
  const value = groups.reduce((acc, g) => (acc << 16n) | BigInt(parseInt(g, 16)), 0n)
  // an IPv4-mapped address is that IPv4 address
  if (value >> 32n === 0xffffn) return { bits: 32, value: value & 0xffffffffn }
  return { bits: 128, value }
}

/** Is the address inside the prefix? A prefix without a length is one address. */
export function inPrefix(ip: string, prefix: string): boolean {
  const [base, len] = prefix.split('/')
  const a = parseIp(ip)
  const b = parseIp(base)
  if (!a || !b || a.bits !== b.bits) return false
  const n = len === undefined ? a.bits : Number(len)
  if (!Number.isInteger(n) || n < 0 || n > a.bits) return false
  const shift = BigInt(a.bits - n)
  return a.value >> shift === b.value >> shift
}

/** Can this address be reached from the internet? False for loopback, private, link-local and carrier-NAT ranges, and for text that is no address. */
export function isPublicIp(ip: string): boolean {
  const a = parseIp(ip)
  if (!a) return false
  if (a.bits === 32) return !['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.168.0.0/16'].some((p) => inPrefix(ip, p))
  return !['::/127', 'fc00::/7', 'fe80::/10'].some((p) => inPrefix(ip, p))
}

/**
 * Do two addresses belong to the same connection? IPv4: the same address. IPv6: the same /64, because
 * a device holds a whole /64 and uses several addresses from it at once (privacy extensions).
 */
export function sameAddress(a: string, b: string): boolean {
  const x = parseIp(a)
  const y = parseIp(b)
  if (!x || !y || x.bits !== y.bits) return false
  return x.bits === 32 ? x.value === y.value : x.value >> 64n === y.value >> 64n
}

/** 4 or 6; null when the text is no address. */
export const ipFamily = (ip: string): 4 | 6 | null => {
  const a = parseIp(ip)
  return a ? (a.bits === 32 ? 4 : 6) : null
}
