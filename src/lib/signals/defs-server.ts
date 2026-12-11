import type { SignalDef } from './types'
import { matchBotKeywords, parseUa, platformToOs } from './ua'

const na = (summary: string) => ({ status: 'na' as const, summary })
const pageHeaders = (ctx: Parameters<SignalDef['evaluate']>[0]) => ctx.page?.headers ?? null

export const serverSignals: SignalDef[] = [
  {
    id: 'ua_bot_keyword',
    name: 'User-Agent says "bot"',
    category: 'identity',
    weight: 5,
    how: 'The User-Agent header is the first thing a server sees. Honest crawlers and HTTP libraries announce themselves (GPTBot, ChatGPT-User, Claude-User, PerplexityBot, curl, python-requests…). A site just string-matches it — the cheapest bot check there is, and robots.txt rules key off it.',
    evade: 'Browser-based agents send a normal browser User-Agent. Fetch tools would need to claim a browser UA — which then has to stay consistent with every other header (see the consistency checks), and many operators deliberately keep their bot UA so sites can apply policy.',
    evaluate(ctx) {
      const h = pageHeaders(ctx)
      if (!h) return na('The page HTML was never requested (no server request recorded).')
      const ua = h['user-agent'] ?? ''
      if (!ua) return { status: 'fail', summary: 'No User-Agent header at all.', evidence: { ua } }
      const hits = matchBotKeywords(ua)
      if (hits.length) return { status: 'fail', summary: `User-Agent contains: ${hits.slice(0, 4).join(', ')}`, evidence: { ua, matched: hits } }
      if (!parseUa(ua).looksLikeBrowser) return { status: 'warn', summary: 'User-Agent does not look like a mainstream browser.', evidence: { ua } }
      return { status: 'pass', summary: 'Looks like a normal browser User-Agent.', evidence: { ua } }
    },
  },
  {
    id: 'ua_headless',
    name: 'Headless browser UA',
    category: 'identity',
    weight: 5,
    how: 'Headless Chrome historically put "HeadlessChrome" in its User-Agent (and client hint brands). Default Puppeteer / Playwright headless setups still do unless overridden.',
    evade: 'Use Chrome\'s new headless mode with an overridden UA, or run headed (real window, e.g. under Xvfb).',
    evaluate(ctx) {
      const h = pageHeaders(ctx)
      if (!h) return na('No page request recorded.')
      const ua = h['user-agent'] ?? ''
      const brands = h['sec-ch-ua'] ?? ''
      if (/headless/i.test(ua) || /headless/i.test(brands))
        return { status: 'fail', summary: '"Headless" appears in the User-Agent / client hints.', evidence: { ua, 'sec-ch-ua': brands } }
      return { status: 'pass', summary: 'No headless marker in request headers.' }
    },
  },
  {
    id: 'hdr_accept_language',
    name: 'Accept-Language header',
    category: 'identity',
    weight: 3,
    how: 'Every real browser sends Accept-Language (e.g. "en-US,en;q=0.9") on page loads. Many HTTP libraries and fetch tools omit it. Missing it is a classic first-request tell.',
    evade: 'Send a realistic Accept-Language that matches the browser locale (navigator.languages) and IP country.',
    evaluate(ctx) {
      const h = pageHeaders(ctx)
      if (!h) return na('No page request recorded.')
      const v = h['accept-language']
      if (!v) return { status: 'fail', summary: 'Accept-Language missing.' }
      if (!/^[a-z]{2,3}/i.test(v) || v === '*') return { status: 'warn', summary: `Unusual Accept-Language: "${v}"` }
      return { status: 'pass', summary: `Accept-Language: ${v}` }
    },
  },
  {
    id: 'hdr_accept',
    name: 'Accept header for a page load',
    category: 'identity',
    weight: 2,
    how: 'Browsers navigating to a page send Accept: text/html,application/xhtml+xml,… . Libraries send "*/*" or nothing. Fetch tools that convert pages to markdown sometimes ask for text/markdown.',
    evade: 'Send the exact Accept header the claimed browser sends for top-level navigations.',
    evaluate(ctx) {
      const h = pageHeaders(ctx)
      if (!h) return na('No page request recorded.')
      const v = h['accept']
      if (!v) return { status: 'fail', summary: 'Accept header missing.' }
      if (!v.includes('text/html')) return { status: 'fail', summary: `Accept is "${v.slice(0, 80)}" (no text/html).`, evidence: { accept: v } }
      if (!v.includes('application/xhtml+xml')) return { status: 'warn', summary: 'Accept mentions text/html but not the full browser list.', evidence: { accept: v } }
      return { status: 'pass', summary: 'Browser-style Accept header.', evidence: { accept: v } }
    },
  },
  {
    id: 'hdr_accept_encoding',
    name: 'Accept-Encoding header',
    category: 'identity',
    weight: 1,
    how: 'Modern browsers advertise gzip, deflate, br (and zstd in Chrome). Simple clients advertise less, or nothing.',
    evade: 'Advertise the same encodings as the claimed browser version.',
    evaluate(ctx) {
      const h = pageHeaders(ctx)
      if (!h) return na('No page request recorded.')
      const v = h['accept-encoding']
      if (!v) return { status: 'warn', summary: 'Accept-Encoding missing.' }
      if (!/br/.test(v)) return { status: 'warn', summary: `Accept-Encoding "${v}" lacks brotli.` }
      return { status: 'pass', summary: `Accept-Encoding: ${v}` }
    },
  },
  {
    id: 'hdr_sec_fetch',
    name: 'Fetch metadata (Sec-Fetch-*)',
    category: 'identity',
    weight: 3,
    how: 'Chrome, Edge, Firefox and Safari attach Sec-Fetch-Mode/Dest/Site/User headers to every request. A top-level navigation says mode=navigate, dest=document. Scripts that copy a browser UA usually forget these.',
    evade: 'Use a real browser engine, or copy the complete header set (not just the UA) for the claimed browser.',
    evaluate(ctx) {
      const h = pageHeaders(ctx)
      if (!h) return na('No page request recorded.')
      const ua = parseUa(h['user-agent'])
      const mode = h['sec-fetch-mode']
      const dest = h['sec-fetch-dest']
      if (!mode && !dest) {
        if (ua.looksLikeBrowser && (ua.majorVersion ?? 0) >= 80)
          return { status: 'fail', summary: 'Claims a modern browser but sent no Sec-Fetch-* headers.' }
        return { status: 'warn', summary: 'No Sec-Fetch-* headers (non-browser client).' }
      }
      if (mode !== 'navigate' || dest !== 'document')
        return { status: 'warn', summary: `Sec-Fetch-Mode=${mode ?? '∅'}, Dest=${dest ?? '∅'} (expected navigate/document).` }
      return { status: 'pass', summary: `navigate / document, site=${h['sec-fetch-site'] ?? '?'}, user=${h['sec-fetch-user'] ?? '∅'}` }
    },
  },
  {
    id: 'hdr_client_hints',
    name: 'Client hints vs User-Agent',
    category: 'consistency',
    weight: 3,
    how: 'Chromium browsers send Sec-CH-UA client hints (brand, version, platform) alongside the UA. A Chrome UA with no hints, hints from a different platform, or hints sent by a "Firefox" UA reveal a spoofed identity.',
    evade: 'Keep sec-ch-ua, sec-ch-ua-platform and sec-ch-ua-mobile consistent with the User-Agent — easiest by not overriding the UA of a real Chromium.',
    evaluate(ctx) {
      const h = pageHeaders(ctx)
      if (!h) return na('No page request recorded.')
      const ua = parseUa(h['user-agent'])
      const brands = h['sec-ch-ua']
      const plat = platformToOs(h['sec-ch-ua-platform'])
      const mobile = h['sec-ch-ua-mobile']
      if (!brands) {
        if (ua.chromium && (ua.majorVersion ?? 0) >= 90)
          return { status: 'warn', summary: 'Chromium UA but no Sec-CH-UA client hints.' }
        return { status: 'na', summary: 'No client hints (expected for non-Chromium clients).' }
      }
      if (!ua.chromium) return { status: 'fail', summary: 'Client hints sent, but the UA claims a non-Chromium browser.', evidence: { brands, ua: ua.raw } }
      const issues: string[] = []
      if (plat && plat !== ua.os && !(plat === 'linux' && ua.os === 'android')) issues.push(`platform ${h['sec-ch-ua-platform']} vs UA ${ua.os}`)
      if (mobile && (mobile === '?1') !== ua.mobile) issues.push(`mobile=${mobile} vs UA mobile=${ua.mobile}`)
      const vm = brands.match(/"(?:Google Chrome|Chromium|Microsoft Edge)";v="(\d+)"/)
      if (vm && ua.majorVersion && parseInt(vm[1], 10) !== ua.majorVersion) issues.push(`brand v${vm[1]} vs UA v${ua.majorVersion}`)
      if (issues.length) return { status: 'fail', summary: `Mismatch: ${issues.join('; ')}`, evidence: { brands, platform: h['sec-ch-ua-platform'], mobile } }
      return { status: 'pass', summary: 'Client hints agree with the User-Agent.', evidence: { brands, platform: h['sec-ch-ua-platform'] } }
    },
  },
  {
    id: 'hdr_shape',
    name: 'Header set completeness',
    category: 'identity',
    weight: 1,
    how: 'Real browsers send a rich, very regular set of headers (Accept, Accept-Language, Accept-Encoding, Sec-Fetch-*, Upgrade-Insecure-Requests, client hints…). Sites fingerprint the set — and on raw TCP servers, the order. Fetch tools typically send 3–6 headers.',
    evade: 'Use a real browser network stack, or tools like curl-impersonate that replay a browser\'s exact header set and order.',
    evaluate(ctx) {
      const h = pageHeaders(ctx)
      if (!h) return na('No page request recorded.')
      const browserish = ['accept', 'accept-language', 'accept-encoding', 'user-agent', 'upgrade-insecure-requests', 'sec-fetch-mode', 'sec-fetch-dest', 'sec-fetch-site']
      const present = browserish.filter((k) => h[k])
      const missing = browserish.filter((k) => !h[k])
      if (present.length <= 4) return { status: 'fail', summary: `Only ${present.length}/8 standard browser headers.`, evidence: { missing } }
      if (missing.length) return { status: 'warn', summary: `Missing: ${missing.join(', ')}`, evidence: { missing } }
      return { status: 'pass', summary: 'All standard browser navigation headers present.' }
    },
  },
  {
    id: 'ip_reputation',
    name: 'IP reputation (datacenter / VPN / proxy)',
    category: 'network',
    weight: 4,
    how: 'Sites look up the connecting IP\'s ASN and reputation. Traffic from AWS, GCP, Azure, Hetzner and other hosting providers is rarely a person at home. VPN, proxy, Tor and known-abuser lists add more risk. Cloud browser agents usually exit from datacenters.',
    evade: 'Route through residential or mobile proxies, or run the agent on the user\'s own machine/browser (local agents inherit the user\'s home IP — the single biggest advantage of extension-based agents).',
    evaluate(ctx) {
      const p = ctx.page
      if (!p) return na('No page request recorded.')
      const intel = p.ipIntel
      if (!p.ip) return na('Client IP not available.')
      if (!intel) return { status: 'na', summary: `IP ${p.ip}: not looked up (local/private address).` }
      if (!intel.ok) return { status: 'na', summary: `IP lookup failed: ${intel.error ?? 'unknown'}`, evidence: { ip: p.ip } }
      const org = intel.company || intel.asnOrg || 'unknown network'
      const flags = [
        intel.isDatacenter && 'datacenter/hosting',
        intel.isVpn && 'VPN',
        intel.isProxy && 'proxy',
        intel.isTor && 'Tor',
        intel.isAbuser && 'abuse-listed',
        intel.isCrawler && 'known crawler',
      ].filter(Boolean) as string[]
      const evidence = { ip: p.ip, asn: intel.asn, org, type: intel.asnType ?? intel.companyType, flags }
      if (intel.isDatacenter || intel.isTor || intel.isAbuser || intel.isCrawler)
        return { status: 'fail', summary: `${flags.join(', ')} — ${org}${intel.asn ? ` (AS${intel.asn})` : ''}`, evidence }
      if (intel.isVpn || intel.isProxy) return { status: 'warn', summary: `${flags.join(', ')} — ${org}`, evidence }
      return { status: 'pass', summary: `Residential/business network — ${org}${intel.isMobile ? ' (mobile carrier)' : ''}`, evidence }
    },
  },
  {
    id: 'tls_fingerprint',
    name: 'TLS fingerprint (JA4/JA3)',
    category: 'network',
    weight: 0,
    how: 'Before any HTTP is exchanged, the TLS ClientHello (cipher suites, extensions, ALPN) identifies the client\'s network stack. JA3/JA4 hashes of it differ between Chrome, Firefox, curl, Python and Go — so a "Chrome" UA with a Python TLS fingerprint is caught instantly. Edge networks (Cloudflare, Vercel, Akamai) compute this for every request.',
    evade: 'Use a real browser, or libraries that impersonate a browser\'s TLS stack (curl-impersonate, curl_cffi, tls-client, uTLS).',
    evaluate(ctx) {
      const tls = ctx.page?.tls ?? {}
      const entries = Object.entries(tls).filter(([, v]) => v)
      if (!entries.length) return na('The hosting edge did not expose a TLS fingerprint for this request.')
      return { status: 'info', summary: entries.map(([k, v]) => `${k}: ${String(v).slice(0, 36)}`).join(' · '), evidence: Object.fromEntries(entries) }
    },
  },
]
