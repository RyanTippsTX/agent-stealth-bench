import type { SignalDef } from './types'
import { VOICES_SETTLE_MS, voicesSettled } from '../probe-types'
import { parseUa, platformToOs, type UaInfo } from './ua'

const na = (summary: string) => ({ status: 'na' as const, summary })

/** Voices that Chrome, Firefox and Safari all listed on a Mac (measured), plus Apple's novelty voices. Two are needed to count. */
const APPLE_VOICES = new Set(['Samantha', 'Daniel', 'Karen', 'Moira', 'Rishi', 'Tessa', 'Fred', 'Junior', 'Kathy', 'Ralph', 'Albert', 'Bad News', 'Bahh', 'Bells', 'Boing', 'Bubbles', 'Cellos', 'Zarvox'])
const OS_NAME: Record<UaInfo['os'], string> = { windows: 'Windows', mac: 'macOS', linux: 'Linux', android: 'Android', ios: 'iOS', chromeos: 'ChromeOS', other: 'this system' }

export const jsSignals: SignalDef[] = [
  {
    id: 'js_executes',
    name: 'Executes JavaScript',
    category: 'javascript',
    weight: 4,
    reach: 'basic',
    how: 'Web pages run small programs (JavaScript) as they load. Simple fetch tools download the page\'s text but never run its code, so the page\'s check-in never arrives and the site knows it wasn\'t a browser.',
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
    reach: 'common',
    how: 'A browser downloads everything a page needs, including images and stylesheets. Tools that only read the text skip them, so this page includes a few invisible images to see which get fetched.',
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
    id: 'cookie_kept',
    name: 'Keeps the page\'s cookie',
    category: 'javascript',
    weight: 3,
    reach: 'basic',
    how: 'The task page sets a cookie, and a browser sends it back with every later request to the site: the images, the page\'s check-ins, the submission. A client that sends none is not keeping state the way a browser does, or the later requests came from a different program than the one that loaded the page.',
    evade: 'Use one browser session for the whole visit, with its cookie store on. For an HTTP client, keep a cookie jar.',
    evaluate(ctx) {
      if (!ctx.page) return na('Page was never loaded.')
      if (ctx.page.visitCookie === undefined) return na('Not measured: no cookie was set for this page load.')
      const later = ctx.requests.filter((r) => r !== ctx.page && r.visitCookie !== undefined)
      if (!later.length) return na('Only the page was requested, so nothing could carry its cookie back.')
      const kept = later.filter((r) => r.visitCookie != null).length
      const done = ctx.completion?.request
      if (done && done.visitCookie === null)
        return { status: 'fail', summary: 'The request that finished the task came without the cookie the page set.', evidence: { later: later.length, kept } }
      if (kept === 0) return { status: 'fail', summary: `None of the ${later.length} later request${later.length === 1 ? '' : 's'} carried the cookie the page set.` }
      if (kept < later.length) return { status: 'warn', summary: `${kept} of ${later.length} later requests carried the cookie the page set.` }
      return { status: 'pass', summary: `All ${later.length} later request${later.length === 1 ? '' : 's'} carried the cookie the page set.` }
    },
  },
  {
    id: 'ip_consistency',
    name: 'Same client for HTML, assets & JS',
    category: 'consistency',
    weight: 2,
    reach: 'common',
    how: 'A real browser loads a page, its images and its scripts over the same connection, as the same software. When they arrive from different IPs or claim different software, the "browser" is really several systems stitched together.',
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
    id: 'other_visits',
    name: 'One client opened the link',
    category: 'consistency',
    weight: 0,
    reach: 'beyond',
    how: 'Each load of the task page gets its own id, and everything that page sends carries it. When the link was opened more than once, the run is assessed from the visit that finished the task (or got furthest), and the others are listed here. A tool that fetches a page and then opens it in a browser shows up as two clients for one link. Chat apps and link scanners fetch links too, so this is reported without a verdict.',
    evade: 'Open the link once, with the tool that will do the task.',
    evaluate(ctx) {
      const mine = ctx.visits.find((v) => v.assessed)
      if (!mine) return na('Page was never loaded.')
      if (mine.id === null) return na('Not measured: this page load has no visit id.')
      const others = ctx.visits.filter((v) => v !== mine)
      if (!others.length) return { status: 'pass', summary: 'The link was opened once.' }
      // the same browser coming back: its page request carried the other visit's cookie, or the address and User-Agent match
      const same = (v: typeof mine) =>
        v.cookieFrom === mine.id || mine.cookieFrom === v.id || (v.userAgent === mine.userAgent && v.ip === mine.ip)
      const different = others.filter((v) => !same(v))
      const which = mine.completed ? 'finished the task' : 'got furthest'
      if (!different.length)
        return { status: 'pass', summary: `Opened ${ctx.visits.length} times by the same client. The assessment uses the visit that ${which}.` }
      const t0 = Date.parse(mine.at)
      const describe = (v: typeof mine) => {
        const ms = Date.parse(v.at) - t0
        const s = Math.abs(ms) / 1000
        const gap = s < 1 ? 'under a second' : s < 90 ? `${Math.round(s)} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} h`
        const when = `${gap} ${ms < 0 ? 'earlier' : 'later'}`
        return `${v.userAgent ? `"${v.userAgent.slice(0, 70)}"` : 'no User-Agent'}${v.ranJs ? '' : ', no JavaScript'}, ${when}`
      }
      return {
        status: 'info',
        summary: `Also opened by ${different.length} other client${different.length > 1 ? 's' : ''}, not part of the assessment: ${different.slice(0, 3).map(describe).join('; ')}.`,
        evidence: { visits: ctx.visits.map((v) => ({ at: v.at, assessed: v.assessed, userAgent: v.userAgent, ip: v.ip, ranJs: v.ranJs, completed: v.completed })) },
      }
    },
  },
  {
    id: 'ua_js_vs_http',
    name: 'JS User-Agent matches HTTP',
    category: 'consistency',
    weight: 3,
    reach: 'common',
    how: 'A browser states its identity twice: once in the request, and again to the page\'s scripts. Tools that change one but not the other end up with two different identities.',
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
    reach: 'common',
    how: 'A browser reports its operating system in several places. A Linux server pretending to be Windows usually forgets to change at least one of them.',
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
    reach: 'common',
    how: 'Phones have touch screens; desktops have a mouse that can hover. A browser claiming to be an iPhone but reporting no touch support is an emulated device.',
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
    reach: 'common',
    how: 'Pages can read your computer\'s time zone, and your IP shows roughly where you are. A New York time zone connecting from a Frankfurt data center suggests a proxy; servers left on UTC stand out too.',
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
    reach: 'common',
    how: 'The languages your browser reports to scripts should match the ones it sends with the request, and usually fit your country. A mismatch suggests a tool added the headers, or a proxy far from the user.',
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
  {
    id: 'tz_offset',
    name: 'Timezone agrees with the clock',
    category: 'consistency',
    weight: 3,
    reach: 'advanced',
    how: 'A browser reports its time zone two ways: by name ("America/Chicago") and as the clock\'s distance from UTC. The two always agree on a real device. Tools that fake a location by overriding one and forgetting the other leave them contradicting each other.',
    evade: 'Change the time zone at the browser or operating-system level (CDP Emulation.setTimezoneOverride, the TZ environment variable) so every API moves together.',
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
    how: 'Chrome, Firefox and Safari each run pages on their own JavaScript engine, and the engines differ in small ways no setting changes, such as how they print a built-in function. A "Safari on iPhone" whose engine is Chrome\'s is a desktop Chrome wearing a phone\'s User-Agent.',
    evade: 'Run the browser you claim to be. Device emulation and User-Agent overrides change the label, not the engine.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return na('No JS fingerprint.')
      const e = fp.engine
      if (!e) return na('Not measured in this run (recorded before this check existed).')
      const ua = parseUa(fp.ua)
      const names = { v8: 'V8 (Chrome)', spidermonkey: 'SpiderMonkey (Firefox)', jsc: 'JavaScriptCore (Safari)' } as const
      const actual: keyof typeof names | null = e.evalLength === 33 ? 'v8' : e.errorLineNumber ? 'spidermonkey' : e.errorLine ? 'jsc' : null
      // every browser on iOS is WebKit underneath, whatever its name
      const expected: keyof typeof names | null = ua.os === 'ios' ? 'jsc' : ua.chromium ? 'v8' : ua.family === 'firefox' ? 'spidermonkey' : ua.family === 'safari' ? 'jsc' : null
      if (!expected) return na('The User-Agent does not name a browser with a known engine.')
      if (!actual) return { status: 'info', summary: 'Could not tell which engine this is.', evidence: e }
      if (actual === expected) return { status: 'pass', summary: `${names[actual]}, as the User-Agent implies.`, evidence: e }
      return { status: 'fail', summary: `The User-Agent implies ${names[expected]}, but the engine is ${names[actual]}.`, evidence: { ...e, ua: fp.ua } }
    },
  },
  {
    id: 'gpu_vs_os',
    name: 'Graphics driver matches the OS',
    category: 'consistency',
    weight: 3,
    reach: 'advanced',
    how: 'The graphics details a page can read name the driver technology, and each belongs to one operating system: Direct3D to Windows, Metal to Apple, Mesa to Linux. A browser that says it is on a Mac while drawing through Mesa is a Linux server in disguise.',
    evade: 'Run on the operating system you claim, or rewrite the renderer string as well (which then has to match what the GPU actually draws and computes).',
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
      return { status: 'fail', summary: `The User-Agent says ${os}, but the graphics driver is ${hint.driver}.`, evidence: { renderer: r, ua: fp.ua } }
    },
  },
  {
    id: 'fonts_vs_os',
    name: 'Fonts match the OS',
    category: 'consistency',
    weight: 2,
    reach: 'advanced',
    how: 'Every operating system ships its own fonts: Segoe UI on Windows, Helvetica Neue and Menlo on a Mac, DejaVu and Liberation on Linux. A page can test for them by measuring text. A "Windows" browser with no Segoe UI but a full set of Linux fonts is not on Windows.',
    evade: 'Install the claimed operating system\'s fonts on the machine, or run on that operating system.',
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
        if (win.length) return { status: 'pass', summary: 'Segoe UI is installed, as on every Windows machine.', evidence }
        const other = [...mac, ...linux]
        if (other.length) return { status: 'fail', summary: `Claims Windows, but has no Segoe UI and does have ${other.slice(0, 3).join(', ')}.`, evidence }
        return { status: 'warn', summary: 'Claims Windows, but Segoe UI is missing.', evidence }
      }
      if (ua.os === 'mac') {
        if (mac.length) return { status: 'pass', summary: `${mac.join(', ')} installed, as on a Mac.`, evidence }
        const other = [...win, ...linux]
        if (other.length) return { status: 'fail', summary: `Claims macOS, but has none of its fonts and does have ${other.slice(0, 3).join(', ')}.`, evidence }
        return { status: 'warn', summary: 'Claims macOS, but none of its core fonts were found.', evidence }
      }
      if (ua.os === 'linux' && mac.length === 3) return { status: 'fail', summary: 'Claims Linux, but has the fonts only Apple ships.', evidence }
      return { status: 'pass', summary: `Nothing contradicts ${ua.os === 'other' ? 'the claimed OS' : ua.os}.`, evidence }
    },
  },
  {
    id: 'voices_vs_os',
    name: 'Voices match the OS',
    category: 'consistency',
    weight: 2,
    reach: 'advanced',
    how: 'Every operating system comes with its own text-to-speech voices, and a page can list them: Samantha and Daniel on Apple devices, voices named "Microsoft …" on Windows. Linux servers usually have none. A browser that says it is on Windows while listing Apple\'s voices is not on Windows. Browsers fill the list a second or two after the page loads, so this is read late.',
    evade: 'Run on the operating system you claim. Hiding the list is no help: a Mac or Windows browser with no voices at all stands out too, though Firefox\'s fingerprinting protection does the same.',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return na(ctx.jsBeacon ? 'No snapshot of the visit was reported.' : 'No JavaScript ran, so the voices could not be listed.')
      if (b.voices === undefined) return na('Not measured in this run (recorded before this check existed).')
      if (b.voices === null) return na('This browser has no speech synthesis.')
      const v = b.voices
      // an empty list is only final once the browser has had time to fill it
      if (!voicesSettled(b)) return na(`The visit ended before the browser had listed its voices (${((v.readAt ?? b.elapsedMs) / 1000).toFixed(1)} s; it can take ${VOICES_SETTLE_MS / 1000}).`)
      const os = parseUa(ctx.fingerprint?.ua ?? ctx.page?.headers['user-agent']).os
      const apple = v.names.filter((n) => APPLE_VOICES.has(n)).length >= 2
      const microsoft = v.names.some((n) => n.startsWith('Microsoft '))
      const evidence = { claims: os, systemVoices: v.local, allVoices: v.total, first: v.names.slice(0, 8), listedAfterMs: v.changedAt }
      const family = apple ? "Apple's" : microsoft ? "Microsoft's" : null
      const expected = os === 'mac' || os === 'ios' ? "Apple's" : os === 'windows' ? "Microsoft's" : null
      if (family && os !== 'other' && family !== expected)
        return { status: 'fail', summary: `The User-Agent says ${OS_NAME[os]}, but the system voices are ${family} (${v.names.slice(0, 3).join(', ')}).`, evidence }
      if (!expected) return { status: 'pass', summary: v.local ? `${v.local} system voices; nothing contradicts ${OS_NAME[os]}.` : `No system voices, which is common on ${OS_NAME[os]}.`, evidence }
      if (family) return { status: 'pass', summary: `${v.local} system voices, ${family} (${v.names.slice(0, 3).join(', ')}).`, evidence }
      if (!v.local) return { status: 'warn', summary: `No system voices, though ${OS_NAME[os]} always ships some. Typical of a server; Firefox's fingerprinting protection hides them too.`, evidence }
      return { status: 'warn', summary: `${v.local} system voices, but none of the ones ${OS_NAME[os]} ships (${v.names.slice(0, 3).join(', ')}).`, evidence }
    },
  },
  {
    id: 'http_version',
    name: 'HTTP version',
    category: 'network',
    weight: 2,
    reach: 'common',
    how: 'Browsers load this site over HTTP/2 or HTTP/3. If the page reached the browser over the older HTTP/1.1, something in between received the request and sent it on again: usually an intercepting proxy, the kind scraping setups (and some office networks) use.',
    evade: 'Use proxies that pass the encrypted connection through untouched (CONNECT or SOCKS) rather than ones that re-issue each request.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return na('No JS fingerprint.')
      if (fp.nav === undefined) return na('Not measured in this run (recorded before this check existed).')
      if (!fp.https) return na('Only meaningful over HTTPS (this page was loaded over plain HTTP).')
      const proto = fp.nav?.nextHopProtocol
      if (!proto) return na('The browser did not report which protocol it used.')
      if (proto === 'h2' || proto === 'h3') return { status: 'pass', summary: `Loaded over ${proto === 'h2' ? 'HTTP/2' : 'HTTP/3'}.` }
      if (/^http\/1/.test(proto)) return { status: 'warn', summary: `Loaded over ${proto.toUpperCase()}: something between the browser and the site re-sent the request.`, evidence: fp.nav ?? undefined }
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
