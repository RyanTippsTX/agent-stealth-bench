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
    how: 'The WebDriver spec requires automated browsers to set navigator.webdriver = true. Selenium, Puppeteer and Playwright launch Chrome with this flag on by default. One line of JS reads it.',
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
    how: 'Besides the UA, headless Chrome exposes "HeadlessChrome" in navigator.userAgentData brands and in worker scopes.',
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
    how: 'Drivers inject helpers into the page: ChromeDriver\'s cdc_… document properties, Playwright\'s __playwright* bindings, Puppeteer\'s __puppeteer_evaluation_script__ source URLs, Selenium\'s _selenium / __webdriver_* keys, PhantomJS\'s callPhantom, Nightmare\'s __nightmare. A site enumerates window and document keys.',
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
    how: 'Automation tools talk to Chrome over the DevTools Protocol and enable its Runtime domain. A page can notice: it logs an Error whose "stack" property is a getter — the getter only runs when something (CDP Runtime / an open DevTools) serializes console messages.',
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
    how: 'Stealth plugins hide automation by overriding getters like navigator.webdriver, plugins or permissions.query in JavaScript. Native functions stringify as "function x() { [native code] }"; JS replacements often don\'t, or the property moves from the prototype to the object itself.',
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
    how: 'Desktop Chrome always reports a fixed list of 5 PDF viewer plugins. Old headless Chrome reported 0, and some automation setups still do.',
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
    how: 'Some headless/automation setups leave navigator.languages empty or set to just one bare value.',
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
    how: 'Real Chrome exposes a window.chrome object (with runtime, loadTimes, csi…). Old headless Chrome and some Chromium embeddings lack it while still claiming "Chrome".',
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
    how: 'In headless Chrome, Notification.permission says "denied" while navigator.permissions.query({name:"notifications"}) says "prompt" — an impossible combination in a normal browser.',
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
    how: 'WebGL reveals the GPU via WEBGL_debug_renderer_info. Servers have no GPU, so headless and cloud browsers render with software: "SwiftShader", "llvmpipe", "Mesa OffScreen" or a virtual-machine adapter. Real laptops say "Apple M2", "Intel Iris", "NVIDIA…".',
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
    how: 'A real browser window has toolbars, so outerHeight > innerHeight, and sits inside a realistic screen. Headless/virtual displays show 0×0 outer windows, inner == outer, the default 800×600 / 1280×720 screens, or windows larger than the screen.',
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
    how: 'navigator.hardwareConcurrency and deviceMemory describe the machine. Tiny containers report 1–2 cores; a "gaming PC" UA on a 1-core VM is suspicious. Weak signal alone.',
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
    how: 'Spoofing scripts often patch only the main window. A fresh iframe or a Web Worker has its own navigator — if its userAgent, webdriver flag or CPU count differ from the page\'s, the main window was tampered with.',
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
    how: 'Drawing text and shapes to a hidden canvas produces slightly different pixels per GPU/driver/font stack. The hash is stable for a device and identical across a fleet of identical cloud browsers.',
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
    how: 'An OfflineAudioContext renders an oscillator through a compressor; tiny floating-point differences identify the audio stack.',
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
    how: 'Rendering a WebGL scene and hashing the pixels, plus the list of supported parameters/extensions, identifies the GPU + driver.',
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
    how: 'Measuring text in candidate fonts reveals which are installed. Desktop OSes ship dozens; minimal Linux containers have only a couple (DejaVu, Liberation), which stands out next to a "Windows" UA.',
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
