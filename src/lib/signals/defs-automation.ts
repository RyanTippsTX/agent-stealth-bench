import type { SignalDef } from './types'
import { parseUa } from './ua'

const na = (summary: string) => ({ status: 'na' as const, summary })
const noFp = () => na('No JavaScript fingerprint was recorded.')

export const automationSignals: SignalDef[] = [
  {
    id: 'webdriver',
    name: 'navigator.webdriver',
    category: 'automation',
    weight: 5,
    reach: 'basic',
    how: 'Browsers can report automated control through navigator.webdriver. This check reads the value and looks for changes in how the browser exposes it.',
    otherCauses: 'A developer may be running an authorized test or debugging a browser. An extension can change the property. A false value cannot rule out automation.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      if (fp.webdriver === true) return { status: 'fail', summary: 'navigator.webdriver is true.' }
      if (fp.webdriverDescriptor === 'own-property' || fp.webdriverDescriptor === 'patched-getter')
        return { status: 'warn', summary: `navigator.webdriver is ${String(fp.webdriver)} with an unusual property descriptor (${fp.webdriverDescriptor}).` }
      return { status: 'pass', summary: `navigator.webdriver is ${String(fp.webdriver)}.` }
    },
  },
  {
    id: 'headless_js',
    name: 'Headless browser in JavaScript',
    category: 'automation',
    weight: 4,
    reach: 'basic',
    how: 'This check looks for a headless browser label in the User-Agent, brand list and background worker details available to the page.',
    otherCauses: 'Screenshots, document conversion and browser tests can all run without a visible window. This can repeat the same information as the request headers.',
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
    name: 'Automation-related names in the page',
    category: 'automation',
    weight: 5,
    reach: 'common',
    how: 'The page looks for names associated with testing tools in browser objects, document attributes and error reports.',
    otherCauses: 'Debugging tools, browser extensions and a site’s own code can use similar names. A match cannot establish which program is controlling the browser.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      if (fp.automationGlobals.length) return { status: 'fail', summary: `${fp.automationGlobals.length} name${fp.automationGlobals.length === 1 ? '' : 's'} matched the automation list (${fp.automationGlobals.slice(0, 5).join(', ')}).`, evidence: { globals: fp.automationGlobals } }
      return { status: 'pass', summary: 'No known automation globals found.' }
    },
  },
  {
    id: 'cdp_detected',
    name: 'Developer console activity',
    category: 'automation',
    weight: 3,
    reach: 'common',
    how: 'The page logs an error and counts how often Chrome inspects it. Extra reads can happen when another tool is listening to the browser’s developer console.',
    otherCauses: 'Opening DevTools while debugging can produce the same reads. The behavior has changed between browser releases.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      const ua = parseUa(fp.ua)
      if (fp.cdp) {
        if (!ua.chromium) return na('This check reads Chrome\'s console behavior; not applicable to this browser.')
        // on its own Chrome formats no stack and reads `name` once; a listening client makes it do both again
        if (fp.cdp.prepareStackTrace > 0 || fp.cdp.nameReads > 1)
          return { status: 'warn', summary: 'Extra reads of a console error, consistent with open DevTools or a listening client.', evidence: fp.cdp }
        return { status: 'pass', summary: 'No extra console reads observed.', evidence: fp.cdp }
      }
      // runs recorded with the original trap (a getter on Error.stack)
      if (fp.cdpStackTrap) return { status: 'warn', summary: 'Console inspection observed, consistent with open DevTools or a listening client.' }
      if (ua.chromium && (ua.majorVersion ?? 0) >= 138)
        return na('This run used an older trap that Chrome 138 and later no longer set off, so it says nothing either way.')
      return { status: 'pass', summary: 'Console trap did not fire.' }
    },
  },
  {
    id: 'native_tamper',
    name: 'Changes to browser functions',
    category: 'automation',
    weight: 3,
    reach: 'common',
    how: 'The page inspects a few browser functions and properties for differences from their usual built-in form.',
    otherCauses: 'Extensions, accessibility software, privacy protections and compatibility scripts can wrap browser functions for legitimate reasons.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      if (fp.nativeTamper.length) return { status: 'fail', summary: `Unusual function or property details for ${fp.nativeTamper.slice(0, 4).join(', ')}`, evidence: { tampered: fp.nativeTamper } }
      return { status: 'pass', summary: 'No changes found in the functions checked.' }
    },
  },
  {
    id: 'plugins',
    name: 'PDF plugins and file types',
    category: 'automation',
    weight: 2,
    reach: 'common',
    how: 'The browser may list built-in PDF viewers and the file types it can display. This check looks for an empty plugin list on selected desktop browsers.',
    otherCauses: 'Built-in PDF viewing can be disabled by the user or by policy. The list also varies by browser and device.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      const ua = parseUa(fp.ua)
      if (ua.mobile) return { status: 'na', summary: `Plugin count skipped for a mobile User-Agent (${fp.pluginsLength} listed).` }
      if (fp.pluginsLength === 0 && (ua.chromium || ua.family === 'firefox' || ua.family === 'safari'))
        return { status: 'warn', summary: 'No plugins were listed for this desktop browser.' }
      return { status: 'pass', summary: `${fp.pluginsLength} plugins, ${fp.mimeTypesLength} MIME types.` }
    },
  },
  {
    id: 'languages_empty',
    name: 'Browser languages',
    category: 'automation',
    weight: 2,
    reach: 'common',
    how: 'The page checks whether the browser shares a list of preferred languages with JavaScript.',
    otherCauses: 'A privacy tool can restrict the list, or an embedded browser may have no configured languages. A single language is enough for this check.',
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
    how: 'Some Chromium browsers make a window.chrome object available to pages. This check looks for it when the User-Agent names a Chromium browser.',
    otherCauses: 'This object is specific to certain browser builds. Embedded views and other Chromium-based products can expose different features.',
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
    name: 'Notification permissions',
    category: 'automation',
    weight: 3,
    reach: 'common',
    how: 'Two browser features describe notification permission. This check looks for one reporting “denied” while the other says the browser would prompt.',
    otherCauses: 'Private browsing, browser policies and differences in how permissions are implemented can affect these answers. The page does not request notification access.',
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
    how: 'WebGL can report which graphics software draws a page. This check looks for software rendering, virtual graphics hardware or an unavailable reading.',
    otherCauses: 'Remote desktops, driver problems, hardware acceleration settings and privacy protections can change the renderer or make WebGL unavailable.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      if (!fp.webgl || fp.webgl.error) return { status: 'warn', summary: `WebGL unavailable${fp.webgl?.error ? `: ${fp.webgl.error}` : ''}.` }
      const r = `${fp.webgl.unmaskedVendor ?? ''} ${fp.webgl.unmaskedRenderer ?? fp.webgl.renderer ?? ''}`.trim()
      if (/swiftshader|llvmpipe|softpipe|mesa offscreen|software|lavapipe/i.test(r)) return { status: 'fail', summary: `Renderer name suggests software rendering (${r}).` }
      if (/vmware|virtualbox|parallels|hyper-v|microsoft basic render|virgl|qxl/i.test(r)) return { status: 'warn', summary: `Renderer name suggests virtual graphics (${r}).` }
      return { status: 'pass', summary: r || 'renderer hidden' }
    },
  },
  {
    id: 'window_geometry',
    name: 'Screen & window geometry',
    category: 'automation',
    weight: 2,
    reach: 'common',
    how: 'This check compares the screen, browser window and page dimensions. It looks for missing dimensions, common test sizes and unusual differences between them.',
    otherCauses: 'Full-screen mode, zoom, display scaling, multiple monitors and window managers can all change these measurements.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      const { screen: s, window: w } = fp
      const issues: string[] = []
      let fail = false
      if (w.outerWidth === 0 || w.outerHeight === 0) { issues.push('a reported outer window dimension is zero'); fail = true }
      if (w.innerWidth > s.width + 1 || w.innerHeight > s.height + 1) { issues.push('window larger than screen'); fail = true }
      if ((s.width === 800 && s.height === 600) || (s.width === 0 && s.height === 0)) issues.push(`screen ${s.width}×${s.height}`)
      // Emulated screens are set to the page size, so the real window (page plus toolbars) ends up bigger than its "screen".
      // The margin covers maximized Windows windows, which overhang by 8px a side.
      if (w.outerWidth > s.width + 20 || w.outerHeight > s.height + 20) issues.push('outer window exceeds the reported screen size')
      if (w.outerWidth > 0 && w.outerHeight === w.innerHeight && !parseUa(fp.ua).mobile) issues.push('equal outer and inner heights')
      const summary = `screen ${s.width}×${s.height}, outer ${w.outerWidth}×${w.outerHeight}, inner ${w.innerWidth}×${w.innerHeight}, dpr ${fp.devicePixelRatio}`
      if (issues.length) return { status: fail ? 'fail' : 'warn', summary: `${issues.join('; ')} — ${summary}` }
      return { status: 'pass', summary }
    },
  },
  {
    id: 'hardware',
    name: 'Reported CPU and memory',
    category: 'automation',
    weight: 1,
    reach: 'common',
    how: 'The page reads the number of logical processors available to the browser and, where supported, an approximate memory size. Only a very low processor count is flagged here.',
    otherCauses: 'Browsers can limit or round these values. Older hardware, a virtual desktop or a shared computing environment can also report few processors.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      const s = `${fp.hardwareConcurrency ?? '?'} cores, ${fp.deviceMemory ?? '?'} GB`
      if ((fp.hardwareConcurrency ?? 4) <= 1) return { status: 'warn', summary: `${s} reported.` }
      return { status: 'pass', summary: s }
    },
  },
  {
    id: 'chrome_build',
    name: 'Chromium build and media support',
    category: 'automation',
    weight: 3,
    reach: 'advanced',
    how: 'This check looks at the browser’s brand list and reported support for H.264 video and AAC audio. Testing builds and unbranded Chromium distributions may differ from packaged browsers.',
    otherCauses: 'People use open-source Chromium and test builds directly. Codec support varies with the operating system, distribution and available licenses.',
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
      if (testing) return { status: 'fail', summary: `The brand list includes “${testing}”.`, evidence }
      if (bare && noCodecs) return { status: 'fail', summary: 'Only Chromium identified. The browser reported no H.264 or AAC support.', evidence }
      if (bare) return { status: 'warn', summary: 'Only Chromium was identified in the brand list.', evidence }
      if (noCodecs) return { status: 'warn', summary: 'The browser reported no H.264 or AAC support.', evidence }
      return { status: 'pass', summary: `${products[0] ?? 'No product name reported'}${fp.codecs ? `, reported support for ${[fp.codecs.h264 && 'H.264', fp.codecs.aac && 'AAC'].filter(Boolean).join(' and ')}` : ''}.`, evidence }
    },
  },
  {
    id: 'media_devices',
    name: 'Audio and video devices',
    category: 'automation',
    weight: 2,
    reach: 'advanced',
    how: 'The browser can list audio inputs, audio outputs and cameras available to a page. This check counts the entries returned without asking to record sound or video.',
    otherCauses: 'Device permissions or privacy settings can hide hardware. A desktop may also have no connected camera, speakers or microphone.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      if (fp.mediaDevices === undefined) return na('Not measured in this run (recorded before this check existed).')
      if (!fp.mediaDevices) return na('The page could not read the device list.')
      const d = fp.mediaDevices
      const evidence = { ...d }
      if (d.audioinput + d.audiooutput + d.videoinput === 0)
        return { status: 'warn', summary: 'The browser listed no microphones, speakers or cameras.', evidence }
      const have = [d.audioinput && 'microphone', d.audiooutput && 'speakers', d.videoinput && 'camera'].filter(Boolean)
      return { status: 'pass', summary: `The browser listed ${have.join(', ')}.`, evidence }
    },
  },
  {
    id: 'scope_consistency',
    name: 'Page, frame and worker details',
    category: 'automation',
    weight: 3,
    reach: 'common',
    how: 'A page, an embedded frame and a background worker can each report browser details. This check compares shared values such as the User-Agent, languages and processor count.',
    otherCauses: 'Extensions and privacy protections may affect only some contexts. Browser limits can also change which details a worker or frame can read.',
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
      return { status: 'pass', summary: 'No mismatch found in the available frame and worker readings.' }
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
    how: 'The page draws text and shapes on a canvas and summarizes the resulting pixels in a short hash. You can compare this value across runs.',
    otherCauses: 'Fonts, rendering settings and privacy protections can change the hash on one device. Different devices can also return the same value.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      if (!fp.canvasHash) return { status: 'warn', summary: 'No canvas hash was available.' }
      return { status: 'info', summary: `hash ${fp.canvasHash}` }
    },
  },
  {
    id: 'fp_audio',
    name: 'Audio fingerprint',
    category: 'fingerprint',
    weight: 0,
    reach: 'common',
    how: 'The page processes a short signal offline and summarizes the output in a hash. This calculation uses no microphone input.',
    otherCauses: 'Browser versions and audio processing libraries can change the result. A shared value cannot identify a device or its owner.',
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
    how: 'The page combines WebGL renderer details, graphics limits and supported features into a hash for comparison across runs.',
    otherCauses: 'Several devices can share a graphics driver. Changes to browser settings, drivers or privacy protections can change the value on the same device.',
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
    how: 'The page runs a set of arithmetic operations through WebGL 2 and summarizes the results in a hash. Graphics hardware and drivers can round the results differently.',
    otherCauses: 'Two devices can produce identical results. A software renderer or a driver update can also change the value without changing the physical device.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      if (!fp) return noFp()
      if (fp.gpuMath === undefined) return na('Not measured in this run (recorded before this check existed).')
      if (!fp.gpuMath) return { status: 'warn', summary: 'GPU arithmetic reading unavailable.' }
      return { status: 'info', summary: `hash ${fp.gpuMath}` }
    },
  },
  {
    id: 'fp_fonts',
    name: 'Fonts visible to the page',
    // This counts visible fonts. The rendering hashes above are unscored.
    category: 'automation',
    weight: 1,
    reach: 'common',
    how: 'The page estimates whether selected fonts are available by comparing text widths. This check looks for very few matches on desktop browsers.',
    otherCauses: 'A minimal operating system, language-specific fonts or privacy settings can reduce the number of matches. This sample cannot list every installed font.',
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
