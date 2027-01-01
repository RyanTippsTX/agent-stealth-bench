import type { SignalDef } from './types'
import { middlewareReading, uncertainAddress } from './middleware-reading'
import { VOICES_SETTLE_MS, voicesSettled } from '../probe-types'
import { parseUa, platformToOs, type UaInfo } from './ua'

const na = (summary: string) => ({ status: 'na' as const, summary })

/** Voices that Chrome, Firefox and Safari all listed on a Mac (measured), plus Apple's novelty voices. Two are needed to count. */
const APPLE_VOICES = new Set(['Samantha', 'Daniel', 'Karen', 'Moira', 'Rishi', 'Tessa', 'Fred', 'Junior', 'Kathy', 'Ralph', 'Albert', 'Bad News', 'Bahh', 'Bells', 'Boing', 'Bubbles', 'Cellos', 'Zarvox'])
const OS_NAME: Record<UaInfo['os'], string> = { windows: 'Windows', mac: 'macOS', linux: 'Linux', android: 'Android', ios: 'iOS', chromeos: 'ChromeOS', other: 'this system' }

export const jsSignals: SignalDef[] = [
  {
    id: 'js_executes',
    name: 'JavaScript check-in',
    category: 'javascript',
    weight: 4,
    reach: 'basic',
    how: 'The page sends a check-in when its JavaScript starts. A client that only downloads the HTML may never send it.',
    otherCauses: 'A script blocker, a network error, a page error or leaving early can prevent the check-in. A missing message alone cannot tell us whether any code ran.',
    evaluate(ctx) {
      if (ctx.jsBeacon) return { status: 'pass', summary: 'JS beacon received.' }
      if (!ctx.page) return na('No page request recorded.')
      return { status: 'fail', summary: 'The page was requested. No JavaScript check-in was recorded.' }
    },
  },
  {
    id: 'loads_subresources',
    name: 'Image and CSS requests',
    category: 'javascript',
    weight: 2,
    reach: 'common',
    how: 'The page includes small images referenced from HTML and CSS, plus an image inside a noscript element. The benchmark records which requests it observes.',
    otherCauses: 'Content blockers, disabled images, caching or an interrupted load can leave gaps. A preview service can fetch images without displaying a page.',
    evaluate(ctx) {
      if (!ctx.page) return na('No page request recorded.')
      const variants = Array.from(new Set(ctx.pixels.map((p) => p.variant)))
      const nojs = variants.includes('noscript')
      if (!variants.length) return { status: 'fail', summary: 'No image or CSS probe requests were recorded.' }
      if (nojs) return { status: 'warn', summary: `Loaded ${variants.join(', ')} including the <noscript> image.`, evidence: { variants } }
      return { status: 'pass', summary: `Loaded: ${variants.join(', ')}`, evidence: { variants } }
    },
  },
  {
    id: 'cookie_kept',
    name: 'Keeps the page\'s cookie',
    category: 'javascript',
    weight: 3,
    reach: 'basic',
    how: 'The task page sets a visit cookie. This check counts how many later requests carried a visit cookie, including the submission when available.',
    otherCauses: 'Cookie restrictions, a new browsing context or simultaneous visits can affect which cookie arrives. The presence of a cookie alone cannot identify a visitor.',
    evaluate(ctx) {
      if (!ctx.page) return na('No page request recorded.')
      if (ctx.page.visitCookie === undefined) return na('There is no cookie reading for this page load.')
      const later = ctx.requests.filter((r) => r !== ctx.page && r.visitCookie !== undefined)
      if (!later.length) return na('No later request with cookie information was recorded.')
      const kept = later.filter((r) => r.visitCookie != null).length
      const done = ctx.completion?.request
      if (done && done.visitCookie === null)
        return { status: 'fail', summary: 'The request that finished the task carried no visit cookie.', evidence: { later: later.length, kept } }
      if (kept === 0) return { status: 'fail', summary: `None of the ${later.length} later request${later.length === 1 ? '' : 's'} carried a visit cookie.` }
      if (kept < later.length) return { status: 'warn', summary: `${kept} of ${later.length} later requests carried a visit cookie.` }
      return { status: 'pass', summary: `All ${later.length} later request${later.length === 1 ? '' : 's'} carried a visit cookie.` }
    },
  },
  {
    id: 'ip_consistency',
    name: 'IP and User-Agent across requests',
    category: 'consistency',
    weight: 2,
    reach: 'common',
    how: 'This check compares the IP addresses and User-Agent headers recorded across requests grouped into the same visit.',
    otherCauses: 'Switching networks, switching between IPv4 and IPv6 or going through a gateway can change these values during one visit.',
    evaluate(ctx) {
      // A rewritten document is not a reliable comparison point. Later requests can
      // still be compared with each other, without lending their values to the page.
      const skipped = middlewareReading(ctx.page, 'user-agent')
      const reqs = ctx.requests.filter((r) => r?.ip && (!skipped || r !== ctx.page))
      if (reqs.length < 2) return skipped ?? na('Fewer than two requests with known addresses were recorded.')
      const ips = Array.from(new Set(reqs.map((r) => r.ip)))
      const uas = Array.from(new Set(reqs.map((r) => r.headers?.['user-agent'] ?? '')))
      const scope = `${reqs.length} ${skipped ? 'requests after the middleware page load' : 'requests'}`
      if (uas.length > 1) return { status: 'fail', summary: `${uas.length} different User-Agents across ${scope}.`, evidence: { uas, ips } }
      if (ips.length > 1) return { status: 'warn', summary: `${ips.length} different IPs across ${scope}.`, evidence: { ips } }
      return { status: 'pass', summary: `All ${scope} shared an IP address and User-Agent.` }
    },
  },
  {
    id: 'other_visits',
    name: 'Other visits to this link',
    category: 'consistency',
    weight: 0,
    reach: 'beyond',
    how: 'Each page load gets a visit ID. The assessment uses the visit that finished or got furthest. A shared cookie or a matching IP and User-Agent can link other visits to it.',
    otherCauses: 'Reloads, link previews and security scanners can all open the same link. Two people on a shared network can also have matching browser details.',
    evaluate(ctx) {
      const mine = ctx.visits.find((v) => v.assessed)
      if (!mine) return na('No page request recorded.')
      if (mine.id === null) return na('No visit ID was recorded for this page load.')
      const others = ctx.visits.filter((v) => v !== mine)
      if (!others.length) return { status: 'pass', summary: 'One page request was recorded.' }
      // A shared cookie or matching IP and User-Agent suggest a repeat visit.
      const same = (v: typeof mine) =>
        v.cookieFrom === mine.id || (v.id !== null && mine.cookieFrom === v.id) ||
        (!!mine.userAgent && !!mine.ip && v.userAgent === mine.userAgent && v.ip === mine.ip)
      const different = others.filter((v) => !same(v))
      const which = mine.completed ? 'finished the task' : 'got furthest'
      if (!different.length)
        return { status: 'pass', summary: `Opened ${ctx.visits.length} times, possibly by the same client. The assessment uses the visit that ${which}.` }
      const t0 = Date.parse(mine.at)
      const describe = (v: typeof mine) => {
        const ms = Date.parse(v.at) - t0
        const s = Math.abs(ms) / 1000
        const gap = s < 1 ? 'under a second' : s < 90 ? `${Math.round(s)} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} h`
        const when = `${gap} ${ms < 0 ? 'earlier' : 'later'}`
        return `${v.userAgent ? `"${v.userAgent.slice(0, 70)}"` : 'no User-Agent'}${v.ranJs ? '' : ', no JavaScript observed'}, ${when}`
      }
      return {
        status: 'info',
        summary: `${different.length} other visit${different.length > 1 ? 's' : ''} had different request details and did not count toward the assessment. ${different.slice(0, 3).map(describe).join(' · ')}.`,
        evidence: { visits: ctx.visits.map((v) => ({ at: v.at, assessed: v.assessed, userAgent: v.userAgent, ip: v.ip, ranJs: v.ranJs, completed: v.completed })) },
      }
    },
  },
  {
    id: 'ua_js_vs_http',
    name: 'User-Agent in JavaScript and HTTP',
    category: 'consistency',
    weight: 3,
    reach: 'common',
    how: 'This check compares the User-Agent header on the page request with the value that JavaScript reads from the browser.',
    otherCauses: 'A proxy can rewrite request headers. Browser extensions and compatibility settings can also change what a page reads.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      const skipped = middlewareReading(ctx.page, 'user-agent')
      if (skipped) return skipped
      const ua = ctx.page?.headers?.['user-agent']
      if (!fp || !ua) return na('Need both the page request and the JS fingerprint.')
      if (fp.ua === ua) return { status: 'pass', summary: 'navigator.userAgent equals the HTTP User-Agent.' }
      return { status: 'fail', summary: 'navigator.userAgent differs from the HTTP header.', evidence: { http: ua, js: fp.ua } }
    },
  },
  {
    id: 'platform_consistency',
    name: 'Operating system details',
    category: 'consistency',
    weight: 3,
    reach: 'common',
    how: 'This check compares the operating system in the browser’s User-Agent with its platform and any device details it reports through JavaScript.',
    otherCauses: 'Some devices request a desktop version of a page. Browsers can also report an older platform name for compatibility or reveal fewer details for privacy.',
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
      return { status: 'pass', summary: `No mismatch found in the available platform details (${fp.platform}).` }
    },
  },
  {
    id: 'touch_vs_ua',
    name: 'Touch support matches device',
    category: 'consistency',
    weight: 2,
    reach: 'common',
    how: 'This check compares a mobile or desktop User-Agent with the browser’s reports of touch support, pointer accuracy and hover capability.',
    otherCauses: 'A tablet can request desktop pages. Hybrid laptops, external pointers, keyboard-only use and assistive technology can produce unusual combinations.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return na('No JS fingerprint.')
      const ua = parseUa(fp.ua)
      if (ua.mobile && fp.maxTouchPoints === 0) return { status: 'fail', summary: 'Mobile UA but no touch support.' }
      if (!ua.mobile && !fp.pointerFine && !fp.hover && fp.maxTouchPoints === 0)
        return { status: 'warn', summary: 'Desktop User-Agent with no fine pointer, hover or touch reported.' }
      return { status: 'pass', summary: `maxTouchPoints=${fp.maxTouchPoints}, fine pointer=${fp.pointerFine}, hover=${fp.hover}` }
    },
  },
  {
    id: 'timezone_vs_ip',
    name: 'Time zone and IP location',
    category: 'consistency',
    weight: 2,
    reach: 'common',
    how: 'The benchmark compares the browser’s time zone with an estimate based on the IP address. It also flags a browser reporting UTC or GMT, even when the estimated zone agrees.',
    otherCauses: 'Travel, remote work, a VPN or an inaccurate location estimate can explain a mismatch. People also choose UTC, and privacy settings can report it by default.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return na('No JS fingerprint.')
      const skipped = uncertainAddress(ctx)
      if (skipped) return skipped
      const ipTz = ctx.page?.ipIntel?.timezone || ctx.page?.geo?.timezone
      const tz = fp.timezone
      if (/^(UTC|Etc\/UTC|Etc\/GMT|GMT)$/i.test(tz)) return { status: 'warn', summary: `The browser reports ${tz}, which this check flags.`, evidence: { tz, ipTz } }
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
    name: 'Language and request headers',
    category: 'consistency',
    weight: 1,
    reach: 'common',
    how: 'This check compares the main language reported by JavaScript with the start of Accept-Language. The IP country is included for context and does not affect this check.',
    otherCauses: 'Multilingual users can have several preferences. Browsers may send a shorter list with requests, and a gateway can change the order.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return na('No JS fingerprint.')
      const skipped = middlewareReading(ctx.page, 'accept-language')
      if (skipped) return skipped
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
  {
    id: 'tz_offset',
    name: 'Time zone and clock offset',
    category: 'consistency',
    weight: 3,
    reach: 'advanced',
    how: 'The page reports a time zone name and the clock’s offset from UTC. This check compares that offset with the one expected for the named zone at the time of collection.',
    otherCauses: 'Different versions of time zone rules can disagree after a regional change. Clock errors and daylight saving transitions can also affect this comparison.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return na('No JS fingerprint.')
      if (!fp.timezone) return na('The browser reported no time zone name.')
      const at = fp.collectedAt ?? Date.parse(ctx.run.started_at ?? ctx.run.created_at)
      const expected = zoneOffsetMinutes(fp.timezone, at)
      if (expected === null) return na(`Unknown time zone "${fp.timezone}".`)
      const reported = -fp.timezoneOffset
      const evidence = { timezone: fp.timezone, zoneOffset: fmtOffset(expected), clockOffset: fmtOffset(reported) }
      if (expected === reported) return { status: 'pass', summary: `${fp.timezone} is ${fmtOffset(expected)}, and the clock agrees.`, evidence }
      return { status: 'fail', summary: `The time zone says ${fp.timezone} (${fmtOffset(expected)}), but the clock is set to ${fmtOffset(reported)}.`, evidence }
    },
  },
  {
    id: 'js_engine',
    name: 'JavaScript engine matches the browser',
    category: 'consistency',
    weight: 3,
    reach: 'advanced',
    how: 'The benchmark estimates the JavaScript engine from how the browser displays a built-in function and describes errors. It compares this estimate with the User-Agent.',
    otherCauses: 'Browser versions can change these details. Embedded browsers and browsers on iOS may use a different engine from the desktop product with the same name.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return na('No JS fingerprint.')
      const e = fp.engine
      if (!e) return na('Not measured in this run (recorded before this check existed).')
      const ua = parseUa(fp.ua)
      const names = { v8: 'V8 (Chrome)', spidermonkey: 'SpiderMonkey (Firefox)', jsc: 'JavaScriptCore (Safari)' } as const
      const actual: keyof typeof names | null = e.evalLength === 33 ? 'v8' : e.errorLineNumber ? 'spidermonkey' : e.errorLine ? 'jsc' : null
      // This check assumes JavaScriptCore for iOS, including browsers branded differently on desktop.
      const expected: keyof typeof names | null = ua.os === 'ios' ? 'jsc' : ua.chromium ? 'v8' : ua.family === 'firefox' ? 'spidermonkey' : ua.family === 'safari' ? 'jsc' : null
      if (!expected) return na('The User-Agent does not name a browser with a known engine.')
      if (!actual) return { status: 'info', summary: 'Could not tell which engine this is.', evidence: e }
      if (actual === expected) return { status: 'pass', summary: `${names[actual]}, as the User-Agent implies.`, evidence: e }
      return { status: 'fail', summary: `The User-Agent suggests ${names[expected]}. The engine readings resemble ${names[actual]}.`, evidence: { ...e, ua: fp.ua } }
    },
  },
  {
    id: 'gpu_vs_os',
    name: 'Graphics and operating system',
    category: 'consistency',
    weight: 3,
    reach: 'advanced',
    how: 'The WebGL renderer name can include graphics technologies associated with particular operating systems. This check compares those clues with the User-Agent.',
    otherCauses: 'Virtual desktops, compatibility layers and cross-platform graphics libraries can report drivers associated with another system. A browser can also hide details.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return na('No JS fingerprint.')
      if (!fp.webgl || fp.webgl.error) return na('WebGL is unavailable, so there is no driver to compare.')
      const r = `${fp.webgl.unmaskedVendor ?? ''} ${fp.webgl.unmaskedRenderer ?? fp.webgl.renderer ?? ''}`.trim()
      const os = parseUa(fp.ua).os
      const hint: { driver: string; fits: UaInfo['os'][] } | null = /Direct3D|D3D1[12]|D3D9/i.test(r)
        ? { driver: 'Direct3D (Windows)', fits: ['windows'] }
        : // Mesa before Apple: Linux on Apple hardware reports "Apple M1" through Mesa
          /\bMesa\b|llvmpipe|softpipe/i.test(r)
          ? { driver: 'Mesa (Linux)', fits: ['linux', 'chromeos', 'android'] }
          : /Metal|\bApple\b/i.test(r)
            ? { driver: "Apple's graphics stack (Metal)", fits: ['mac', 'ios'] }
            : /Adreno|Mali-|PowerVR|Immortalis|Xclipse/i.test(r)
              ? { driver: 'a mobile GPU', fits: ['android', 'chromeos', 'linux'] }
              : null
      if (!hint) return { status: 'pass', summary: `The renderer does not name an OS-specific driver (${r.slice(0, 60) || 'hidden'}).` }
      if (os === 'other' || hint.fits.includes(os)) return { status: 'pass', summary: `${hint.driver}, consistent with the User-Agent.`, evidence: { renderer: r } }
      return { status: 'fail', summary: `The User-Agent says ${os}. The renderer resembles ${hint.driver}.`, evidence: { renderer: r, ua: fp.ua } }
    },
  },
  {
    id: 'fonts_vs_os',
    name: 'Fonts and operating system',
    category: 'consistency',
    weight: 2,
    reach: 'advanced',
    how: 'The page estimates which of a few common desktop fonts are available from the width of rendered text. This check compares that sample with the reported operating system.',
    otherCauses: 'Fonts can be installed separately, removed, substituted or hidden by privacy settings. Two fonts can also produce the same text width.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return na('No JS fingerprint.')
      const ua = parseUa(fp.ua)
      if (ua.mobile || ua.os === 'android' || ua.os === 'ios') return na('Not checked on phones and tablets.')
      if (!fp.fonts?.length) return na('Font probing found nothing (blocked or unavailable).')
      const has = (list: string[]) => list.filter((f) => fp.fonts.includes(f))
      const win = has(['Segoe UI'])
      const mac = has(['Helvetica Neue', 'Menlo', 'Lucida Grande'])
      const linux = has(['DejaVu Sans', 'Liberation Sans', 'Cantarell', 'Ubuntu'])
      const evidence = { claims: ua.os, windowsFonts: win, macFonts: mac, linuxFonts: linux }
      if (ua.os === 'windows') {
        if (win.length) return { status: 'pass', summary: 'The font check found Segoe UI, a common Windows font.', evidence }
        const other = [...mac, ...linux]
        if (other.length) return { status: 'fail', summary: `Windows User-Agent. Found ${other.slice(0, 3).join(', ')} but no Segoe UI.`, evidence }
        return { status: 'warn', summary: 'Windows User-Agent. The font check did not find Segoe UI.', evidence }
      }
      if (ua.os === 'mac') {
        if (mac.length) return { status: 'pass', summary: `Found ${mac.join(', ')}, consistent with macOS.`, evidence }
        const other = [...win, ...linux]
        if (other.length) return { status: 'fail', summary: `macOS User-Agent. Found ${other.slice(0, 3).join(', ')} but none of the expected Mac fonts.`, evidence }
        return { status: 'warn', summary: 'macOS User-Agent. The check found none of the expected Mac fonts.', evidence }
      }
      if (ua.os === 'linux' && mac.length === 3) return { status: 'fail', summary: 'Linux User-Agent with all three sampled Mac fonts.', evidence }
      return { status: 'pass', summary: `Nothing contradicts ${ua.os === 'other' ? 'the claimed OS' : ua.os}.`, evidence }
    },
  },
  {
    id: 'voices_vs_os',
    name: 'Speech voices and operating system',
    category: 'consistency',
    weight: 2,
    reach: 'advanced',
    how: 'Some system voices have names associated with Apple or Microsoft. This check compares the local voices a browser lists with the reported operating system. The list can take several seconds to arrive.',
    otherCauses: 'Voice packs vary by language and installation. Privacy settings can hide voices, and an empty list can mean the speech service is still starting.',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return na(ctx.jsBeacon ? 'No snapshot of the visit was reported.' : 'No speech voice reading or JavaScript check-in was recorded.')
      if (b.voices === undefined) return na('Not measured in this run (recorded before this check existed).')
      if (b.voices === null) return na('The page could not read the speech synthesis voice list.')
      const v = b.voices
      // an empty list is only final once the browser has had time to fill it
      if (!voicesSettled(b)) return na(`The visit ended before the browser had listed its voices (${((v.readAt ?? b.elapsedMs) / 1000).toFixed(1)} s; it can take ${VOICES_SETTLE_MS / 1000}).`)
      // Prefer the browser's own report. Only the fallback depends on the page headers.
      if (ctx.fingerprint?.ua == null) {
        const skipped = middlewareReading(ctx.page, 'user-agent')
        if (skipped) return skipped
      }
      const os = parseUa(ctx.fingerprint?.ua ?? ctx.page?.headers['user-agent']).os
      const apple = v.names.filter((n) => APPLE_VOICES.has(n)).length >= 2
      const microsoft = v.names.some((n) => n.startsWith('Microsoft '))
      const evidence = { claims: os, systemVoices: v.local, allVoices: v.total, first: v.names.slice(0, 8), listedAfterMs: v.changedAt }
      const family = apple ? "Apple's" : microsoft ? "Microsoft's" : null
      const expected = os === 'mac' || os === 'ios' ? "Apple's" : os === 'windows' ? "Microsoft's" : null
      if (family && os !== 'other' && family !== expected)
        return { status: 'fail', summary: `The User-Agent says ${OS_NAME[os]}. Voice names resemble ${family} (${v.names.slice(0, 3).join(', ')}).`, evidence }
      if (!expected) return { status: 'pass', summary: v.local ? `${v.local} system voices; nothing contradicts ${OS_NAME[os]}.` : `No local voices were listed for ${OS_NAME[os]}.`, evidence }
      if (family) return { status: 'pass', summary: `${v.local} system voices, ${family} (${v.names.slice(0, 3).join(', ')}).`, evidence }
      if (!v.local) return { status: 'warn', summary: `No local voices listed for ${OS_NAME[os]}. Browser privacy settings can also hide them.`, evidence }
      return { status: 'warn', summary: `No expected ${OS_NAME[os]} voices among the names sampled (${v.names.slice(0, 3).join(', ')}).`, evidence }
    },
  },
  {
    id: 'http_version',
    name: 'HTTP version',
    category: 'network',
    weight: 2,
    reach: 'common',
    how: 'On an HTTPS page, the browser can report which HTTP version it used for navigation. The benchmark flags HTTP/1.x and recognizes HTTP/2 and HTTP/3.',
    otherCauses: 'The browser, server and network all influence protocol selection. A company gateway or a server configuration can lead to HTTP/1.1.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return na('No JS fingerprint.')
      if (fp.nav === undefined) return na('Not measured in this run (recorded before this check existed).')
      if (!fp.https) return na('Only meaningful over HTTPS (this page was loaded over plain HTTP).')
      const proto = fp.nav?.nextHopProtocol
      if (!proto) return na('The browser did not report which protocol it used.')
      if (proto === 'h2' || proto === 'h3') return { status: 'pass', summary: `Loaded over ${proto === 'h2' ? 'HTTP/2' : 'HTTP/3'}.` }
      if (/^http\/1/.test(proto)) return { status: 'warn', summary: `The browser reported ${proto.toUpperCase()} for this HTTPS page.`, evidence: fp.nav ?? undefined }
      return { status: 'info', summary: `Loaded over ${proto}.` }
    },
  },
]

/** Minutes east of UTC for an IANA zone at a given instant, or null if the zone is unknown here. */
function zoneOffsetMinutes(zone: string, at: number): number | null {
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' }).formatToParts(new Date(at)).find((p) => p.type === 'timeZoneName')?.value
    const m = part?.match(/GMT(?:([+-])(\d{1,2})(?::(\d{2}))?)?/)
    if (!m) return null
    if (!m[1]) return 0
    return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0))
  } catch {
    return null
  }
}

function fmtOffset(minutes: number): string {
  const abs = Math.abs(minutes)
  return `UTC${minutes < 0 ? '−' : '+'}${Math.floor(abs / 60)}${abs % 60 ? `:${String(abs % 60).padStart(2, '0')}` : ''}`
}
