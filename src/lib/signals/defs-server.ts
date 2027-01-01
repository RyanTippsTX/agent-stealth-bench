import { hostingInferred } from '../probe-types'
import type { SignalDef } from './types'
import { middlewareReading, uncertainAddress } from './middleware-reading'
import { matchBotKeywords, parseUa, platformToOs } from './ua'
import { readJa4, type BrowserFamily } from './ja4'
import { describeMatches } from '../agent-ranges'

const na = (summary: string) => ({ status: 'na' as const, summary })
const pageHeaders = (ctx: Parameters<SignalDef['evaluate']>[0]) => ctx.page?.headers ?? null

export const serverSignals: SignalDef[] = [
  {
    id: 'ua_bot_keyword',
    name: 'User-Agent name',
    category: 'identity',
    weight: 5,
    reach: 'basic',
    how: 'The User-Agent header describes the software making the request. This check looks for crawler and HTTP tool names, missing headers and formats it does not recognize.',
    otherCauses: 'A link preview, search crawler or manual command-line request can match. A name is a claim about software. It cannot establish who sent the request or whether it was abusive.',
    evaluate(ctx) {
      const h = pageHeaders(ctx)
      if (!h) return na('No page request recorded.')
      const skipped = middlewareReading(ctx.page, 'user-agent')
      if (skipped) return skipped
      const ua = h['user-agent'] ?? ''
      if (!ua) return { status: 'fail', summary: 'No User-Agent header recorded.', evidence: { ua } }
      const hits = matchBotKeywords(ua)
      if (hits.length) return { status: 'fail', summary: `User-Agent contains: ${hits.slice(0, 4).join(', ')}`, evidence: { ua, matched: hits } }
      if (!parseUa(ua).looksLikeBrowser) return { status: 'warn', summary: 'User-Agent does not look like a mainstream browser.', evidence: { ua } }
      return { status: 'pass', summary: 'The User-Agent names a recognized browser.', evidence: { ua } }
    },
  },
  {
    id: 'ua_headless',
    name: 'Headless browser headers',
    category: 'identity',
    weight: 5,
    reach: 'basic',
    how: 'A headless browser can run without a visible window. This check looks for the word “Headless” in the User-Agent and browser brand headers.',
    otherCauses: 'People use headless browsers for testing, screenshots and document previews. A headless label says little about the purpose of a visit.',
    evaluate(ctx) {
      const h = pageHeaders(ctx)
      if (!h) return na('No page request recorded.')
      const skipped = middlewareReading(ctx.page, 'user-agent', 'sec-ch-ua')
      if (skipped) return skipped
      const ua = h['user-agent'] ?? ''
      const brands = h['sec-ch-ua'] ?? ''
      if (/headless/i.test(ua) || /headless/i.test(brands))
        return { status: 'fail', summary: '"Headless" appears in the User-Agent / client hints.', evidence: { ua, 'sec-ch-ua': brands } }
      return { status: 'pass', summary: 'No headless marker in request headers.' }
    },
  },
  {
    id: 'web_bot_auth',
    name: 'Declared identity',
    category: 'identity',
    weight: 0,
    reach: 'common',
    how: 'Some requests include HTTP signature headers. Web Bot Auth uses them to declare an agent identity. The benchmark reads the declaration without verifying the signature or checking who controls the key.',
    otherCauses: 'HTTP signatures have other uses, including service requests. A declaration can be incomplete or inaccurate. Even a verified signature would leave the question of abuse open.',
    evaluate(ctx) {
      const h = pageHeaders(ctx)
      if (!h) return na('No page request recorded.')
      const skipped = middlewareReading(ctx.page, 'signature-agent')
      if (skipped) return skipped
      const agentHeader = h['signature-agent']
      const input = h['signature-input']
      if (!agentHeader && !input && !h['signature']) return { status: 'info', summary: 'No HTTP signature headers observed.' }
      const param = (name: string) => input?.match(new RegExp(`;\\s*${name}=("?)([^";]+)\\1`))?.[2]
      const agents = Array.from(agentHeader?.matchAll(/"(https?:\/\/[^"]+)"/g) ?? [], (m) => m[1])
      const tag = param('tag')
      const evidence = {
        'signature-agent': agentHeader,
        agent: agents[0],
        tag,
        keyid: param('keyid'),
        created: param('created'),
        expires: param('expires'),
        signaturePresent: !!h['signature'],
        verified: false,
      }
      if (!agents.length)
        return { status: 'info', summary: 'HTTP signature headers observed. No agent identity was recognized or verified.', evidence }
      const signed = evidence.signaturePresent ? 'The signature and operator are unverified.' : 'No signature was recorded. The operator is unverified.'
      return { status: 'info', summary: `Declared identity in HTTP headers. ${signed} These headers alone do not establish abuse.`, evidence }
    },
  },
  {
    id: 'hdr_accept_language',
    name: 'Accept-Language header',
    category: 'identity',
    weight: 3,
    reach: 'basic',
    how: 'Accept-Language lists preferred languages for a response. This check looks for a missing header, a wildcard or an unfamiliar language format.',
    otherCauses: 'Privacy settings, a browser with no language preference or a gateway can limit the languages sent. A wildcard is valid HTTP.',
    evaluate(ctx) {
      const h = pageHeaders(ctx)
      if (!h) return na('No page request recorded.')
      const skipped = middlewareReading(ctx.page, 'accept-language')
      if (skipped) return skipped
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
    reach: 'basic',
    how: 'The Accept header lists response formats. This check looks for the HTML and XHTML entries often sent when opening a document.',
    otherCauses: 'An embedded browser, a link preview or a request for data can ask for different formats. A wildcard also accepts HTML.',
    evaluate(ctx) {
      const h = pageHeaders(ctx)
      if (!h) return na('No page request recorded.')
      const skipped = middlewareReading(ctx.page, 'accept')
      if (skipped) return skipped
      const v = h['accept']
      if (!v) return { status: 'fail', summary: 'Accept header missing.' }
      if (!v.includes('text/html')) return { status: 'fail', summary: `Accept is "${v.slice(0, 80)}" (no text/html).`, evidence: { accept: v } }
      if (!v.includes('application/xhtml+xml')) return { status: 'warn', summary: 'Accept includes text/html and omits application/xhtml+xml.', evidence: { accept: v } }
      return { status: 'pass', summary: 'Browser-style Accept header.', evidence: { accept: v } }
    },
  },
  {
    id: 'hdr_accept_encoding',
    name: 'Accept-Encoding header',
    category: 'identity',
    weight: 1,
    reach: 'basic',
    how: 'Accept-Encoding lists compression formats the client can read. This check looks for Brotli support on the page request.',
    otherCauses: 'Browsers can advertise different formats over plain HTTP. A proxy or hosting platform can also change the list.',
    evaluate(ctx) {
      const h = pageHeaders(ctx)
      if (!h) return na('No page request recorded.')
      const skipped = middlewareReading(ctx.page, 'accept-encoding')
      if (skipped) return skipped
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
    reach: 'common',
    how: 'Fetch Metadata headers describe the purpose of a request. This check compares its mode and destination with those of a page navigation.',
    otherCauses: 'In-app navigation can fetch data in the background. Older browsers may omit these headers, and a gateway can change them.',
    evaluate(ctx) {
      const h = pageHeaders(ctx)
      if (!h) return na('No page request recorded.')
      const ua = parseUa(h['user-agent'])
      const skipped = middlewareReading(ctx.page, 'sec-fetch-mode', 'sec-fetch-dest')
      if (skipped) return skipped
      const mode = h['sec-fetch-mode']
      const dest = h['sec-fetch-dest']
      if (!mode && !dest) {
        if (ua.looksLikeBrowser && (ua.majorVersion ?? 0) >= 80)
          return { status: 'fail', summary: 'The User-Agent names a recent browser. Fetch mode and destination are missing.' }
        return { status: 'warn', summary: 'No fetch mode or destination header observed.' }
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
    reach: 'common',
    how: 'Some browsers send client hints about their version, platform and device type. This check compares those values with the User-Agent when available.',
    otherCauses: 'Browser support varies. Firefox and Safari commonly omit these hints. Privacy policies, compatibility settings and network intermediaries can change which details arrive.',
    evaluate(ctx) {
      const h = pageHeaders(ctx)
      if (!h) return na('No page request recorded.')
      const ua = parseUa(h['user-agent'])
      const skipped = middlewareReading(ctx.page, 'sec-ch-ua', 'sec-ch-ua-platform', 'sec-ch-ua-mobile')
      if (skipped) return skipped
      const brands = h['sec-ch-ua']
      const plat = platformToOs(h['sec-ch-ua-platform'])
      const mobile = h['sec-ch-ua-mobile']
      if (!brands) {
        if (ua.chromium && (ua.majorVersion ?? 0) >= 90)
          return { status: 'warn', summary: 'Chromium UA but no Sec-CH-UA client hints.' }
        return { status: 'na', summary: 'No client hints were available for comparison.' }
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
    name: 'Page request headers',
    category: 'identity',
    weight: 1,
    reach: 'basic',
    how: 'The benchmark counts a small set of headers commonly seen on a page request. It allows for a missing upgrade header on Safari and iOS.',
    otherCauses: 'A browser update can change the set. Extensions and network gateways can also remove headers. Several header flags can reflect a single change.',
    evaluate(ctx) {
      const h = pageHeaders(ctx)
      if (!h) return na('No page request recorded.')
      const browserish = ['accept', 'accept-language', 'accept-encoding', 'user-agent', 'upgrade-insecure-requests', 'sec-fetch-mode', 'sec-fetch-dest', 'sec-fetch-site']
      const skipped = middlewareReading(ctx.page, ...browserish)
      if (skipped) return skipped
      const present = browserish.filter((k) => h[k])
      // Safari 27.2 on Mac and iPhone omitted this header in the recorded runs. Allow that on iOS too.
      const ua = parseUa(h['user-agent'])
      const safari = ua.family === 'safari' || ua.os === 'ios'
      const missing = browserish.filter((k) => !h[k] && !(safari && k === 'upgrade-insecure-requests'))
      if (present.length <= 4) return { status: 'fail', summary: `Only ${present.length}/8 standard browser headers.`, evidence: { missing } }
      if (missing.length) return { status: 'warn', summary: `Missing: ${missing.join(', ')}`, evidence: { missing } }
      return { status: 'pass', summary: 'All headers expected by this check are present.' }
    },
  },
  {
    id: 'ip_reputation',
    name: 'IP reputation and published ranges',
    category: 'network',
    weight: 4,
    reach: 'basic',
    how: 'This check compares the page request’s IP address with network classifications and address ranges published by agent and crawler providers. When the provider lacks a hosting or VPN classification, a network name can suggest one. A name alone can only warn. A range match cannot authenticate the operator or establish abuse.',
    otherCauses: 'A workplace gateway, VPN or shared hosting provider can put many unrelated visitors on the same address. Network labels can be wrong and published lists can be incomplete or out of date.',
    evaluate(ctx) {
      const p = ctx.page
      if (!p) return na('No page request recorded.')
      const skipped = uncertainAddress(ctx)
      if (skipped) return skipped
      const intel = p.ipIntel
      if (!p.ip) return na('Client IP not available.')
      // A network match describes the range only. We have no authenticated operator identity.
      const agents = p.agentNetwork
      const named = agents?.matches.length ? describeMatches(agents.matches) : null
      const matchSummary = named && `A published address of ${named} matches the request. The operator is unverified.`
      const lists = !agents
        ? undefined
        : agents.checked === 0
          ? 'not checked'
          : `${agents.checked} checked${agents.missing.length ? `, ${agents.missing.length} unavailable` : ''}${agents.oldest ? `, oldest copy from ${agents.oldest.slice(0, 10)}` : ''}`
      if (!intel || !intel.ok) {
        if (matchSummary) return { status: 'fail', summary: matchSummary, evidence: { ip: p.ip, agentLists: lists, published: agents!.matches } }
        if (!intel) return { status: 'na', summary: `IP ${p.ip}: not looked up (local/private address).` }
        return { status: 'na', summary: `IP lookup failed: ${intel.error ?? 'unknown'}`, evidence: { ip: p.ip, agentLists: lists } }
      }
      const inferred = hostingInferred(intel)
      const org = intel.company || intel.asnOrg || 'unknown network'
      const flags = [
        intel.isDatacenter && (inferred ? 'possible hosting (network name)' : 'datacenter/hosting'),
        intel.isVpn && (intel.vpnInferred ? 'possible VPN (network name)' : 'VPN'),
        intel.isProxy && 'proxy',
        intel.isTor && 'Tor',
        intel.isAbuser && 'abuse-listed',
        intel.isCrawler && 'IP listed as a crawler',
      ].filter(Boolean) as string[]
      const evidence = { ip: p.ip, provider: intel.provider, hostingInferred: inferred, asn: intel.asn, org, type: intel.asnType ?? intel.companyType, flags, agentLists: lists, ...(named ? { published: agents!.matches } : {}) }
      const network = `${org}${intel.asn ? ` (AS${intel.asn})` : ''}`
      if (matchSummary) return { status: 'fail', summary: `${matchSummary} ${flags.length ? `${flags.join(', ')} — ` : ''}${network}`, evidence }
      if ((intel.isDatacenter && !inferred) || intel.isTor || intel.isAbuser || intel.isCrawler)
        return { status: 'fail', summary: `${flags.join(', ')} — ${network}`, evidence }
      if (intel.isDatacenter || intel.isVpn || intel.isProxy) return { status: 'warn', summary: `${flags.join(', ')} — ${org}`, evidence }
      if (inferred) {
        if (!intel.company && !intel.asnOrg) return { status: 'na', summary: 'No provider hosting classification or network name was available.', evidence }
        return { status: 'pass', summary: `No network flags for ${org}. Hosting was estimated from network names.`, evidence }
      }
      return { status: 'pass', summary: `No network flags reported for ${org}${intel.isMobile ? ' (mobile carrier)' : ''}`, evidence }
    },
  },
  {
    id: 'tls_fingerprint',
    name: 'TLS fingerprint (JA4/JA3)',
    category: 'network',
    weight: 0,
    reach: 'common',
    how: 'The hosting service can report a short summary of how an encrypted connection began. JA4 and JA3 describe features of that TLS handshake.',
    otherCauses: 'Different browsers can share a fingerprint. A proxy or hosting service may set up a separate connection, so the handshake can describe an intermediary.',
    evaluate(ctx) {
      const tls = ctx.page?.tls ?? {}
      // the edge's header is also stored under its own name: show each distinct value once, short name first
      const seen = new Set<string>()
      const entries = Object.entries(tls)
        .filter(([, v]) => v)
        .sort(([a], [b]) => a.length - b.length)
        .filter(([, v]) => !seen.has(v!) && !!seen.add(v!))
      if (!entries.length) return na('The hosting edge did not expose a TLS fingerprint for this request.')
      const summary = middlewareReading(ctx.page)?.summary ?? entries.map(([k, v]) => `${k}: ${String(v).slice(0, 36)}`).join(' · ')
      return { status: 'info', summary, evidence: Object.fromEntries(entries) }
    },
  },
  {
    id: 'tls_vs_ua',
    name: 'TLS handshake and User-Agent',
    category: 'consistency',
    weight: 4,
    reach: 'common',
    how: 'The benchmark compares the browser family in the User-Agent with a small set of known TLS handshakes. It uses the page request’s JA4 fingerprint when available.',
    otherCauses: 'A workplace proxy or hosting middleware can open its own connection. Browser updates can change a fingerprint, and tested versions of Chrome and Firefox shared the same cipher list.',
    evaluate(ctx) {
      const h = pageHeaders(ctx)
      if (!h) return na('No page request recorded.')
      const skipped = middlewareReading(ctx.page, 'user-agent')
      if (skipped) return skipped
      const r = readJa4(ctx.page?.tls?.ja4)
      if (!r) return na(ctx.page?.tls?.ja4 ? `Unrecognised fingerprint format: ${ctx.page.tls.ja4}` : 'The hosting edge did not report a TLS fingerprint for this request.')
      const ua = parseUa(h['user-agent'])
      const claimed: BrowserFamily | null = !ua.looksLikeBrowser ? null : ua.os === 'ios' ? 'safari' : ua.chromium ? 'chromium' : ua.family === 'firefox' ? 'firefox' : ua.family === 'safari' ? 'safari' : null
      const evidence = { ja4: r.ja4.raw, handshake: r.label, ciphers: r.ja4.ciphers, alpn: r.ja4.alpn, tls: r.ja4.tlsVersion, claims: claimed ?? 'unrecognized' }
      if (!claimed) return { status: 'info', summary: `Handshake resembles ${r.label}. No recognized browser family to compare.`, evidence }
      const says = { chromium: 'a Chrome-family browser', firefox: 'Firefox', safari: 'Safari' }[claimed]
      if (r.families.includes(claimed)) return { status: 'pass', summary: `The handshake is consistent with ${says}.`, evidence }
      if (r.families.length || r.library) return { status: 'fail', summary: `The User-Agent says ${says}, but the connection was set up like ${r.label}.`, evidence }
      if (!r.browserShaped)
        return { status: 'fail', summary: `The User-Agent names ${says}. The handshake lacks the expected ${r.ja4.tlsVersion !== '13' ? 'TLS 1.3' : 'HTTP/2'} offer.`, evidence }
      return { status: 'warn', summary: `The handshake is not one this benchmark knows for ${says} (${r.ja4.ciphers} ciphers).`, evidence }
    },
  },
]
