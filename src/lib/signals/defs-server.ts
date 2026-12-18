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
    how: 'Every request carries a User-Agent: a short label naming the software that sent it. Crawlers and scripts often label themselves honestly ("GPTBot", "curl", "python-requests"), so a site only has to read the name.',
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
    how: 'A "headless" browser is a real browser running with no window, the usual way to automate one. Older versions say "HeadlessChrome" right in their User-Agent, and default Puppeteer and Playwright setups still do.',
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
    how: 'Every real browser tells the site which languages you prefer (e.g. "en-US,en;q=0.9") when it loads a page. Many scripts and fetch tools never send it, so a missing header is a classic first-request giveaway.',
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
    how: 'When a browser opens a page, it tells the site which formats it can display, starting with web pages (text/html). Scripts typically say "anything" (*/*) or nothing, and page-to-markdown tools sometimes ask for markdown.',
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
    how: 'Browsers tell the site which compression formats they can unpack (gzip, br, and zstd in newer Chrome). Simple tools list fewer, or none.',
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
    how: 'Modern browsers label every request with what caused it, such as "the user opened a page". Scripts that copy a browser\'s User-Agent usually forget these labels.',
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
    how: 'Chrome-based browsers send extra details about themselves (brand, version, operating system) alongside the User-Agent. If those details are missing or contradict it, the browser\'s identity was faked.',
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
    how: 'Real browsers send a large, very consistent set of headers with every page request. Fetch tools usually send only 3–6, so even the overall shape of the request stands out.',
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
    how: 'Your IP address reveals what kind of network you\'re on. People browse from home and mobile networks; bots usually run in cloud data centers like AWS, and VPNs, proxies and Tor add more risk.',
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
    how: 'Before any page is requested, the client and server set up an encrypted connection, and the way a client does that identifies its software. A "Chrome" that connects like a Python script is caught before it asks for anything.',
    evade: 'Use a real browser, or libraries that impersonate a browser\'s TLS stack (curl-impersonate, curl_cffi, tls-client, uTLS).',
    evaluate(ctx) {
      const tls = ctx.page?.tls ?? {}
      const entries = Object.entries(tls).filter(([, v]) => v)
      if (!entries.length) return na('The hosting edge did not expose a TLS fingerprint for this request.')
      return { status: 'info', summary: entries.map(([k, v]) => `${k}: ${String(v).slice(0, 36)}`).join(' · '), evidence: Object.fromEntries(entries) }
    },
  },
]
