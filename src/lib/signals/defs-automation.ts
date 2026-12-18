import type { SignalDef } from './types'
import { parseUa } from './ua'

const na = (summary: string) => ({ status: 'na' as const, summary })
const noFp = () => na('No JS fingerprint (JavaScript did not run).')

export const automationSignals: SignalDef[] = [
  {
    id: 'webdriver',
    name: 'navigator.webdriver',
    category: 'automation',
    weight: 5,
    how: 'Browsers under automated control are required to raise a flag saying so. Selenium, Puppeteer and Playwright raise it by default, and any page can read it with one line of code.',
    evade: 'Launch Chrome with --disable-blink-features=AutomationControlled (keeps the property native and false) rather than deleting/patching it in JS, which leaves its own traces.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      if (fp.webdriver === true) return { status: 'fail', summary: 'navigator.webdriver is true.' }
      if (fp.webdriverDescriptor === 'own-property' || fp.webdriverDescriptor === 'patched-getter')
        return { status: 'warn', summary: `webdriver is ${String(fp.webdriver)} but the property was tampered with (${fp.webdriverDescriptor}).` }
      return { status: 'pass', summary: `navigator.webdriver is ${String(fp.webdriver)} (native).` }
    },
  },
  {
    id: 'headless_js',
    name: 'Headless markers in JS',
    category: 'automation',
    weight: 4,
    how: 'Besides its User-Agent, a headless browser can name itself "HeadlessChrome" in details that the page\'s scripts read directly.',
    evade: 'Override the UA and UA-CH metadata at launch so every scope agrees, or run headed.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      const brands = fp.uaData?.brands?.map((b) => b.brand).join(', ') ?? ''
      const hits = [/headless/i.test(fp.ua) && 'navigator.userAgent', /headless/i.test(brands) && 'userAgentData.brands', /headless/i.test(fp.worker?.ua ?? '') && 'worker UA'].filter(Boolean)
      if (hits.length) return { status: 'fail', summary: `"Headless" found in ${hits.join(', ')}.` }
      return { status: 'pass', summary: 'No headless markers in JS.' }
    },
  },
  {
    id: 'automation_globals',
    name: 'Automation framework globals',
    category: 'automation',
    weight: 5,
    how: 'Automation tools leave traces inside the page, such as variables named __playwright… or cdc_…. A page can list everything that\'s defined and look for these names.',
    evade: 'Use patched drivers (undetected-chromedriver, Patchright/rebrowser) or drive the browser purely over CDP without injecting page-world bindings.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      if (fp.automationGlobals.length) return { status: 'fail', summary: `Found: ${fp.automationGlobals.slice(0, 5).join(', ')}`, evidence: { globals: fp.automationGlobals } }
      return { status: 'pass', summary: 'No known automation globals found.' }
    },
  },
  {
    id: 'cdp_detected',
    name: 'DevTools protocol attached',
    category: 'automation',
    weight: 3,
    how: 'Automation tools drive Chrome through its developer-tools connection, which quietly changes how the browser handles certain page actions. A page can set one of these off and notice the difference.',
    evade: 'Avoid Runtime.enable (Patchright, rebrowser-patches, nodriver do this) or use isolated worlds.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      if (fp.cdpStackTrap) return { status: 'warn', summary: 'console serialization trap fired — CDP Runtime (or DevTools) is attached.' }
      return { status: 'pass', summary: 'Console trap did not fire.' }
    },
  },
  {
    id: 'native_tamper',
    name: 'Patched browser APIs',
    category: 'automation',
    weight: 3,
    how: 'Stealth plugins hide automation by rewriting browser features from inside the page. Built-in features look different from rewritten ones when inspected, so the disguise itself becomes the giveaway.',
    evade: 'Patch at the browser (C++/launch flag) level instead of with injected JS, or use carefully proxied toString — both are arms races.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      if (fp.nativeTamper.length) return { status: 'fail', summary: `Non-native: ${fp.nativeTamper.slice(0, 4).join(', ')}`, evidence: { tampered: fp.nativeTamper } }
      return { status: 'pass', summary: 'Probed APIs are native.' }
    },
  },
  {
    id: 'plugins',
    name: 'Plugins & MIME types',
    category: 'automation',
    weight: 2,
    how: 'Desktop Chrome always reports the same short list of built-in PDF viewers. Some headless and automated setups report none.',
    evade: 'Use Chrome\'s new headless mode or headed Chrome, which expose the normal plugin list.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      const ua = parseUa(fp.ua)
      if (ua.mobile) return { status: 'na', summary: `Mobile browsers report no plugins (${fp.pluginsLength}).` }
      if (fp.pluginsLength === 0 && (ua.chromium || ua.family === 'firefox' || ua.family === 'safari'))
        return { status: 'warn', summary: 'Desktop browser with 0 plugins.' }
      return { status: 'pass', summary: `${fp.pluginsLength} plugins, ${fp.mimeTypesLength} MIME types.` }
    },
  },
  {
    id: 'languages_empty',
    name: 'navigator.languages populated',
    category: 'automation',
    weight: 2,
    how: 'Browsers give scripts a list of your preferred languages. Some automated setups leave it empty or with a single bare entry, which real browsers rarely do.',
    evade: 'Pass a --lang / locale option at launch so languages are filled natively.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      if (!fp.languages?.length) return { status: 'fail', summary: 'navigator.languages is empty.' }
      return { status: 'pass', summary: fp.languages.join(', ') }
    },
  },
  {
    id: 'window_chrome',
    name: 'window.chrome present',
    category: 'automation',
    weight: 2,
    how: 'Real Chrome gives every page a built-in window.chrome object. Some automated or embedded browsers claim to be Chrome but don\'t have it.',
    evade: 'Use a full Chrome build; stealth plugins fake window.chrome but rarely all of it.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      const ua = parseUa(fp.ua)
      if (!ua.chromium) return { status: 'na', summary: 'Not a Chromium UA.' }
      if (!fp.hasWindowChrome) return { status: 'fail', summary: 'Chrome UA without window.chrome.' }
      return { status: 'pass', summary: `window.chrome keys: ${fp.chromeKeys.slice(0, 5).join(', ') || '(none)'}` }
    },
  },
  {
    id: 'permissions_quirk',
    name: 'Notification permission quirk',
    category: 'automation',
    weight: 3,
    how: 'In headless Chrome, two ways of asking "may this page show notifications?" give contradictory answers ("denied" and "ask"). A normal browser never does that.',
    evade: 'Run headed, or patch permissions.query consistently (detectable as tampering).',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      if (fp.notificationPermission === 'denied' && fp.permissionsNotifications === 'prompt')
        return { status: 'fail', summary: 'Notification.permission=denied but permissions.query=prompt.' }
      return { status: 'pass', summary: `Notification=${fp.notificationPermission ?? 'n/a'}, query=${fp.permissionsNotifications ?? 'n/a'}` }
    },
  },
  {
    id: 'webgl_renderer',
    name: 'GPU / WebGL renderer',
    category: 'automation',
    weight: 4,
    how: 'Pages can ask which graphics chip is drawing them. Servers have no real graphics card, so cloud and headless browsers report a software stand-in (like "SwiftShader") instead of something like "Apple M2".',
    evade: 'Run on machines with a real GPU, enable GPU in headless, or spoof the renderer string (which then has to match canvas/WebGL rendering output).',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      if (!fp.webgl || fp.webgl.error) return { status: 'warn', summary: `WebGL unavailable${fp.webgl?.error ? `: ${fp.webgl.error}` : ''}.` }
      const r = `${fp.webgl.unmaskedVendor ?? ''} ${fp.webgl.unmaskedRenderer ?? fp.webgl.renderer ?? ''}`.trim()
      if (/swiftshader|llvmpipe|softpipe|mesa offscreen|software|lavapipe/i.test(r)) return { status: 'fail', summary: `Software renderer: ${r}` }
      if (/vmware|virtualbox|parallels|hyper-v|microsoft basic render|virgl|qxl/i.test(r)) return { status: 'warn', summary: `Virtual GPU: ${r}` }
      return { status: 'pass', summary: r || 'renderer hidden' }
    },
  },
  {
    id: 'window_geometry',
    name: 'Screen & window geometry',
    category: 'automation',
    weight: 2,
    how: 'A real browser window has toolbars and sits on a real screen, so the window is bigger than the page inside it. Virtual displays often report impossible or default sizes, like a 0×0 window or exactly 800×600.',
    evade: 'Run headed or set realistic --window-size and screen metrics that match a common device.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      const { screen: s, window: w } = fp
      const issues: string[] = []
      let fail = false
      if (w.outerWidth === 0 || w.outerHeight === 0) { issues.push('outer window is 0×0'); fail = true }
      if (w.innerWidth > s.width + 1 || w.innerHeight > s.height + 1) { issues.push('window larger than screen'); fail = true }
      if ((s.width === 800 && s.height === 600) || (s.width === 0 && s.height === 0)) issues.push(`screen ${s.width}×${s.height}`)
      if (w.outerWidth > 0 && w.outerHeight === w.innerHeight && !parseUa(fp.ua).mobile) issues.push('no browser chrome (outerHeight == innerHeight)')
      const summary = `screen ${s.width}×${s.height}, outer ${w.outerWidth}×${w.outerHeight}, inner ${w.innerWidth}×${w.innerHeight}, dpr ${fp.devicePixelRatio}`
      if (issues.length) return { status: fail ? 'fail' : 'warn', summary: `${issues.join('; ')} — ${summary}` }
      return { status: 'pass', summary }
    },
  },
  {
    id: 'hardware',
    name: 'CPU & memory profile',
    category: 'automation',
    weight: 1,
    how: 'Browsers report how many processor cores and how much memory the device has. Small cloud machines report 1–2 cores, which is odd for something claiming to be a gaming PC.',
    evade: 'Run on realistic hardware or spoof consistently with the rest of the profile.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      const s = `${fp.hardwareConcurrency ?? '?'} cores, ${fp.deviceMemory ?? '?'} GB`
      if ((fp.hardwareConcurrency ?? 4) <= 1) return { status: 'warn', summary: `${s} — container-sized.` }
      return { status: 'pass', summary: s }
    },
  },
  {
    id: 'scope_consistency',
    name: 'Iframe & worker agree',
    category: 'automation',
    weight: 3,
    how: 'A page can open hidden sub-pages (iframes and workers) that each describe the browser again. Disguise scripts often patch only the main page, so the descriptions disagree.',
    evade: 'Apply overrides at the browser level (CDP/launch flags) so every realm, including workers, is consistent.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      const issues: string[] = []
      if (fp.iframe && !fp.iframe.error) {
        if (fp.iframe.ua !== fp.ua) issues.push('iframe UA differs')
        if (fp.iframe.webdriver !== fp.webdriver) issues.push(`iframe webdriver=${fp.iframe.webdriver}`)
      }
      if (fp.worker && !fp.worker.error) {
        if (fp.worker.ua !== fp.ua) issues.push('worker UA differs')
        if (fp.worker.hardwareConcurrency !== fp.hardwareConcurrency) issues.push('worker CPU count differs')
        if ((fp.worker.languages ?? []).join() !== (fp.languages ?? []).join()) issues.push('worker languages differ')
      }
      if (!fp.iframe && !fp.worker) return na('Iframe/worker probes did not run.')
      if (issues.length) return { status: 'fail', summary: issues.join('; '), evidence: { iframe: fp.iframe, worker: fp.worker } }
      return { status: 'pass', summary: 'Main window, iframe and worker agree.' }
    },
  },
]

export const fingerprintSignals: SignalDef[] = [
  {
    id: 'fp_canvas',
    name: 'Canvas fingerprint',
    category: 'fingerprint',
    weight: 0,
    how: 'Drawing the same shapes and text produces slightly different pixels on each device\'s hardware and fonts. The result works like a device ID, and a fleet of identical cloud browsers all share one.',
    evade: 'Anti-detect browsers add noise per profile (randomization) or match a common device (standardization).',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      if (!fp.canvasHash) return { status: 'warn', summary: 'Canvas blocked or empty.' }
      return { status: 'info', summary: `hash ${fp.canvasHash}` }
    },
  },
  {
    id: 'fp_audio',
    name: 'Audio fingerprint',
    category: 'fingerprint',
    weight: 0,
    how: 'Processing the same sound produces tiny numerical differences on each device\'s audio hardware and software. The result works like a device ID.',
    evade: 'Same as canvas: noise or standardization.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      if (!fp.audioHash) return { status: 'warn', summary: 'Audio fingerprint unavailable.' }
      return { status: 'info', summary: `hash ${fp.audioHash}` }
    },
  },
  {
    id: 'fp_webgl',
    name: 'WebGL fingerprint',
    category: 'fingerprint',
    weight: 0,
    how: 'Rendering the same 3D scene, plus the list of graphics features available, identifies the graphics chip and driver. Like the others, it works as a device ID.',
    evade: 'Real GPU, or consistent spoofing of both strings and output.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      if (!fp.webglHash) return { status: 'warn', summary: 'WebGL fingerprint unavailable.' }
      return { status: 'info', summary: `hash ${fp.webglHash}` }
    },
  },
  {
    id: 'fp_fonts',
    name: 'Installed fonts',
    category: 'fingerprint',
    weight: 1,
    how: 'A page can tell which fonts are installed by measuring text. Desktops ship dozens; bare cloud servers have only a couple, which stands out next to a "Windows" identity.',
    evade: 'Install a realistic font set for the claimed OS.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      const n = fp.fonts.length
      const ua = parseUa(fp.ua)
      if (n <= 2 && !ua.mobile) return { status: 'warn', summary: `Only ${n}/${fp.fontsProbed} common fonts found: ${fp.fonts.join(', ') || 'none'}` }
      return { status: 'info', summary: `${n}/${fp.fontsProbed} probed fonts present`, evidence: { fonts: fp.fonts } }
    },
  },
]
