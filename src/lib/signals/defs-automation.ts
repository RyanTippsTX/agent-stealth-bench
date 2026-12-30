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
    reach: 'basic',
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
    reach: 'basic',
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
    reach: 'common',
    how: 'Automation tools leave traces inside the page, such as variables named __playwright… or cdc_…. A page can list everything that\'s defined and look for these names.',
    evade: 'Use patched drivers (undetected-chromedriver, Patchright/rebrowser) or drive the browser purely over CDP without injecting page-world bindings.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      if (fp.automationGlobals.length) return { status: 'fail', summary: `${fp.automationGlobals.length} automation global${fp.automationGlobals.length === 1 ? '' : 's'} present (${fp.automationGlobals.slice(0, 5).join(', ')}).`, evidence: { globals: fp.automationGlobals } }
      return { status: 'pass', summary: 'No known automation globals found.' }
    },
  },
  {
    id: 'cdp_detected',
    name: 'DevTools protocol attached',
    category: 'automation',
    weight: 3,
    reach: 'common',
    how: 'Automation tools drive Chrome through its developer-tools connection. While one is listening, the browser quietly does extra work on everything a page logs, and a page can count that work. It also happens when a person has DevTools open, so this only warns.',
    evade: 'Avoid Runtime.enable (Patchright, rebrowser-patches, nodriver do this) or use isolated worlds.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      const ua = parseUa(fp.ua)
      if (fp.cdp) {
        if (!ua.chromium) return na('This check reads Chrome\'s console behavior; not applicable to this browser.')
        // on its own Chrome formats no stack and reads `name` once; a listening client makes it do both again
        if (fp.cdp.prepareStackTrace > 0 || fp.cdp.nameReads > 1)
          return { status: 'warn', summary: 'The console is being serialised: a DevTools-protocol client (or open DevTools) is attached.', evidence: fp.cdp }
        return { status: 'pass', summary: 'Nothing is listening to the console.', evidence: fp.cdp }
      }
      // runs recorded with the original trap (a getter on Error.stack)
      if (fp.cdpStackTrap) return { status: 'warn', summary: 'console serialization trap fired — CDP Runtime (or DevTools) is attached.' }
      if (ua.chromium && (ua.majorVersion ?? 0) >= 138)
        return na('This run used an older trap that Chrome 138 and later no longer set off, so it says nothing either way.')
      return { status: 'pass', summary: 'Console trap did not fire.' }
    },
  },
  {
    id: 'native_tamper',
    name: 'Patched browser APIs',
    category: 'automation',
    weight: 3,
    reach: 'common',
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
    reach: 'common',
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
    reach: 'common',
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
    reach: 'common',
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
    reach: 'common',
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
    reach: 'common',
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
    reach: 'common',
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
      // Emulated screens are set to the page size, so the real window (page plus toolbars) ends up bigger than its "screen".
      // The margin covers maximized Windows windows, which overhang by 8px a side.
      if (w.outerWidth > s.width + 20 || w.outerHeight > s.height + 20) issues.push('window is bigger than the screen it claims to be on')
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
    reach: 'common',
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
    id: 'chrome_build',
    name: 'Real Chrome, not bare Chromium',
    category: 'automation',
    weight: 3,
    reach: 'advanced',
    how: 'People run Google Chrome, Edge or another finished product. Automation tools usually download a bare Chromium or "Chrome for Testing" build instead. Those builds say so in their brand list, and plain Chromium cannot play the licensed video and audio formats (H.264, AAC) that every shipping browser can.',
    evade: 'Drive the real installed browser (Playwright\'s channel: "chrome", Puppeteer\'s executablePath) instead of the bundled build.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      const ua = parseUa(fp.ua)
      if (!ua.chromium) return na('Not a Chrome-family User-Agent.')
      const brands = fp.uaData?.brands?.map((b) => b.brand) ?? []
      if (!brands.length && !fp.codecs) return na('Nothing to judge the build by in this run.')
      const testing = brands.find((b) => /for testing/i.test(b))
      // what is left after the engine name and the deliberately meaningless "Not A Brand" entry
      const products = brands.filter((b) => !/^chromium$/i.test(b) && !/not[^a-z]*a[^a-z]*brand/i.test(b))
      const bare = brands.length > 0 && !products.length
      const noCodecs = fp.codecs ? !fp.codecs.h264 && !fp.codecs.aac : false
      const evidence = { brands, h264: fp.codecs?.h264 || (fp.codecs ? 'no' : 'not measured'), aac: fp.codecs?.aac || (fp.codecs ? 'no' : 'not measured') }
      if (testing) return { status: 'fail', summary: `The brand list says "${testing}": the build automation tools download.`, evidence }
      if (bare && noCodecs) return { status: 'fail', summary: 'Plain Chromium: no product brand, and it cannot play H.264 or AAC.', evidence }
      if (bare) return { status: 'warn', summary: 'The brand list names only Chromium, not a browser product.', evidence }
      if (noCodecs) return { status: 'warn', summary: 'Cannot play H.264 or AAC, which every shipping Chrome can.', evidence }
      return { status: 'pass', summary: `${products[0] ?? 'A branded build'}${fp.codecs ? ', with H.264 and AAC' : ''}.`, evidence }
    },
  },
  {
    id: 'media_devices',
    name: 'Microphone, speakers, camera',
    category: 'automation',
    weight: 2,
    reach: 'advanced',
    how: 'A page can count the audio and video devices on a machine without asking permission to use them. Laptops, phones and desktops have at least a speaker or a microphone. Cloud servers and containers have none.',
    evade: 'Give the browser fake devices (Chrome\'s --use-fake-device-for-media-stream, a PulseAudio null sink, v4l2loopback).',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      if (fp.mediaDevices === undefined) return na('Not measured in this run (recorded before this check existed).')
      if (!fp.mediaDevices) return na('The browser did not answer (blocked, or the page was not loaded securely).')
      const d = fp.mediaDevices
      const evidence = { ...d }
      if (d.audioinput + d.audiooutput + d.videoinput === 0)
        return { status: 'warn', summary: 'No microphone, speaker or camera of any kind: typical of a server.', evidence }
      const have = [d.audioinput && 'microphone', d.audiooutput && 'speakers', d.videoinput && 'camera'].filter(Boolean)
      return { status: 'pass', summary: `Has ${have.join(', ')}.`, evidence }
    },
  },
  {
    id: 'scope_consistency',
    name: 'Iframe & worker agree',
    category: 'automation',
    weight: 3,
    reach: 'common',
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
        if (fp.worker.timezone && fp.timezone && fp.worker.timezone !== fp.timezone) issues.push(`worker timezone is ${fp.worker.timezone}`)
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
    reach: 'common',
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
    reach: 'common',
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
    reach: 'common',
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
    id: 'fp_gpu_math',
    name: 'GPU arithmetic signature',
    category: 'fingerprint',
    weight: 0,
    reach: 'beyond',
    how: 'Instead of asking the browser which graphics chip it has, this makes the chip do arithmetic and reads back the exact bits. Each GPU family rounds sin, pow and similar functions a little differently, so the answers identify the real hardware even when its name is hidden or faked. The same GPU gives the same answers in different browsers.',
    evade: 'Hard to fake without the hardware: the browser would have to intercept the readback and substitute another GPU\'s answers. Privacy browsers add noise to what pages read back instead.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      if (fp.gpuMath === undefined) return na('Not measured in this run (recorded before this check existed).')
      if (!fp.gpuMath) return { status: 'warn', summary: 'GPU arithmetic unavailable (no WebGL2).' }
      return { status: 'info', summary: `hash ${fp.gpuMath}` }
    },
  },
  {
    id: 'fp_fonts',
    name: 'Installed fonts',
    // scored, unlike the fingerprints proper, so it sits with the other signs of a bare server
    category: 'automation',
    weight: 1,
    reach: 'common',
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
