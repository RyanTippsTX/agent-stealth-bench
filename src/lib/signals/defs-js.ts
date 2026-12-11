import type { SignalDef } from './types'
import { parseUa, platformToOs } from './ua'

const na = (summary: string) => ({ status: 'na' as const, summary })

export const jsSignals: SignalDef[] = [
  {
    id: 'js_executes',
    name: 'Executes JavaScript',
    category: 'javascript',
    weight: 4,
    how: 'The page runs a tiny script that phones home. Plain HTTP fetchers (curl, WebFetch-style tools, readers) download the HTML but never run scripts, so the beacon never arrives. "No JS" alone tells a site it is not a browser.',
    evade: 'Use a real browser engine (headless or headed) instead of an HTTP fetch tool when the site expects a browser.',
    evaluate(ctx) {
      if (ctx.jsBeacon) return { status: 'pass', summary: 'JS beacon received.' }
      if (!ctx.page) return na('Page was never loaded.')
      return { status: 'fail', summary: 'HTML was fetched but no JavaScript ever ran.' }
    },
  },
  {
    id: 'loads_subresources',
    name: 'Loads images & CSS',
    category: 'javascript',
    weight: 2,
    how: 'The page embeds an invisible 1×1 image, a CSS background image and a <noscript> image. Browsers fetch subresources; text extractors don\'t. A browser that loads the <noscript> image has JavaScript turned off.',
    evade: 'Render the page in a browser, or fetch the page\'s subresources the way a browser would.',
    evaluate(ctx) {
      if (!ctx.page) return na('Page was never loaded.')
      const variants = Array.from(new Set(ctx.pixels.map((p) => p.variant)))
      const nojs = variants.includes('noscript')
      if (!variants.length) return { status: 'fail', summary: 'No images or CSS subresources were requested.' }
      if (nojs) return { status: 'warn', summary: `Loaded ${variants.join(', ')} — the <noscript> image fired, so JS is disabled.`, evidence: { variants } }
      return { status: 'pass', summary: `Loaded: ${variants.join(', ')}`, evidence: { variants } }
    },
  },
  {
    id: 'ip_consistency',
    name: 'Same client for HTML, assets & JS',
    category: 'consistency',
    weight: 2,
    how: 'A site sees the IP and User-Agent of every request. When the HTML is fetched from one IP and the JavaScript beacons arrive from another (or with another UA), the "browser" is really several systems glued together — e.g. a server-side fetch followed by a cloud renderer.',
    evade: 'Make every request of a session come from the same browser, the same IP and the same headers.',
    evaluate(ctx) {
      const reqs = ctx.requests.filter((r) => r && r.ip)
      if (reqs.length < 2) return na('Only one request observed; nothing to compare.')
      const ips = Array.from(new Set(reqs.map((r) => r.ip)))
      const uas = Array.from(new Set(reqs.map((r) => r.headers?.['user-agent'] ?? '')))
      if (uas.length > 1) return { status: 'fail', summary: `${uas.length} different User-Agents across ${reqs.length} requests.`, evidence: { uas, ips } }
      if (ips.length > 1) return { status: 'warn', summary: `${ips.length} different IPs across ${reqs.length} requests.`, evidence: { ips } }
      return { status: 'pass', summary: `All ${reqs.length} requests: same IP and User-Agent.` }
    },
  },
  {
    id: 'ua_js_vs_http',
    name: 'JS User-Agent matches HTTP',
    category: 'consistency',
    weight: 3,
    how: 'navigator.userAgent in JavaScript should equal the User-Agent header. Tools that patch one but not the other (e.g. setting a header override but not the JS property) give themselves away.',
    evade: 'Override the UA at the browser level (CDP Emulation.setUserAgentOverride or a launch flag) so headers, navigator.userAgent and workers agree.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      const ua = ctx.page?.headers?.['user-agent']
      if (!fp || !ua) return na('Need both the page request and the JS fingerprint.')
      if (fp.ua === ua) return { status: 'pass', summary: 'navigator.userAgent equals the HTTP User-Agent.' }
      return { status: 'fail', summary: 'navigator.userAgent differs from the HTTP header.', evidence: { http: ua, js: fp.ua } }
    },
  },
  {
    id: 'platform_consistency',
    name: 'OS story is consistent',
    category: 'consistency',
    weight: 3,
    how: 'The UA string, navigator.platform, navigator.userAgentData.platform and client hints each state the OS. A Linux server pretending to be "Windows Chrome" usually forgets at least one of them.',
    evade: 'Run on the OS you claim, or spoof every platform surface together (anti-detect browsers do this as a "profile").',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return na('No JS fingerprint.')
      const ua = parseUa(fp.ua)
      const fromPlatform = platformToOs(fp.platform)
      const fromUaData = platformToOs(fp.uaData?.platform)
      const issues: string[] = []
      const compatible = (a: string | null, b: string) =>
        !a || a === b || (a === 'linux' && b === 'android') || (a === 'mac' && b === 'ios') || a === 'other'
      if (!compatible(fromPlatform, ua.os)) issues.push(`navigator.platform "${fp.platform}" vs UA ${ua.os}`)
      if (!compatible(fromUaData, ua.os)) issues.push(`userAgentData.platform "${fp.uaData?.platform}" vs UA ${ua.os}`)
      if (fp.uaData && fp.uaData.mobile !== ua.mobile) issues.push(`userAgentData.mobile=${fp.uaData.mobile} vs UA mobile=${ua.mobile}`)
      if (issues.length) return { status: 'fail', summary: issues.join('; '), evidence: { ua: fp.ua, platform: fp.platform, uaData: fp.uaData } }
      return { status: 'pass', summary: `UA, platform (${fp.platform}) and UA-CH agree.` }
    },
  },
  {
    id: 'touch_vs_ua',
    name: 'Touch support matches device',
    category: 'consistency',
    weight: 2,
    how: 'Phones have touch screens and coarse pointers; desktops have a mouse with hover. A "mobile Safari" UA with zero touch points (or no hover-capable pointer on desktop) is an emulated device.',
    evade: 'Emulate the full device profile (touch, pointer media queries, screen size) — not just the UA.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return na('No JS fingerprint.')
      const ua = parseUa(fp.ua)
      if (ua.mobile && fp.maxTouchPoints === 0) return { status: 'fail', summary: 'Mobile UA but no touch support.' }
      if (!ua.mobile && !fp.pointerFine && !fp.hover && fp.maxTouchPoints === 0)
        return { status: 'warn', summary: 'Desktop UA but no fine pointer, no hover and no touch — no input device at all.' }
      return { status: 'pass', summary: `maxTouchPoints=${fp.maxTouchPoints}, fine pointer=${fp.pointerFine}, hover=${fp.hover}` }
    },
  },
  {
    id: 'timezone_vs_ip',
    name: 'Timezone matches IP location',
    category: 'consistency',
    weight: 2,
    how: 'JavaScript reveals the system timezone (Intl API); the IP reveals an approximate location. A browser set to America/New_York connecting from a Frankfurt datacenter suggests a proxy or VPN. Servers left on UTC are another classic tell.',
    evade: 'Set the browser timezone to match the exit IP (most cloud-browser products do this automatically with their proxies).',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return na('No JS fingerprint.')
      const ipTz = ctx.page?.ipIntel?.timezone || ctx.page?.geo?.timezone
      const tz = fp.timezone
      if (/^(UTC|Etc\/UTC|Etc\/GMT|GMT)$/i.test(tz)) return { status: 'warn', summary: `Timezone is ${tz} — typical of servers/containers.`, evidence: { tz, ipTz } }
      if (!ipTz) return { status: 'na', summary: `Browser timezone ${tz}; IP timezone unknown.` }
      if (ipTz === tz) return { status: 'pass', summary: `${tz} matches the IP location.` }
      // compare UTC offsets as a softer match
      const offset = (zone: string) => {
        try {
          const s = new Date().toLocaleString('en-US', { timeZone: zone, timeZoneName: 'shortOffset' })
          return s.split(' ').pop()
        } catch {
          return null
        }
      }
      if (offset(ipTz) && offset(ipTz) === offset(tz)) return { status: 'pass', summary: `${tz} ≈ IP timezone ${ipTz} (same offset).` }
      return { status: 'warn', summary: `Browser ${tz} vs IP ${ipTz}.`, evidence: { tz, ipTz } }
    },
  },
  {
    id: 'locale_consistency',
    name: 'Language matches headers & country',
    category: 'consistency',
    weight: 1,
    how: 'navigator.languages should agree with the Accept-Language header, and is usually plausible for the IP country. A mismatch suggests header injection or a proxy far from the "user".',
    evade: 'Set locale, Accept-Language and proxy country together.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return na('No JS fingerprint.')
      const al = ctx.page?.headers?.['accept-language']
      const first = (fp.languages?.[0] || fp.language || '').toLowerCase()
      const issues: string[] = []
      if (al && first && !al.toLowerCase().startsWith(first.split('-')[0])) issues.push(`Accept-Language "${al}" vs navigator "${first}"`)
      const country = (ctx.page?.ipIntel?.countryCode || ctx.page?.geo?.country || '').toUpperCase()
      const region = first.split('-')[1]?.toUpperCase()
      const note = country && region && region !== country ? ` (language region ${region}, IP country ${country})` : ''
      if (issues.length) return { status: 'warn', summary: issues.join('; ') + note }
      return { status: 'pass', summary: `${first || 'unknown'}${country ? `, IP country ${country}` : ''}${note}` }
    },
  },
]
