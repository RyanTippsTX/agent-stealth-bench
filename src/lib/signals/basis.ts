/**
 * The basis concerns the check itself, independent of whether this visit returned a reading.
 * "Measured" requires an observation in the project notes. A unit-test fixture alone does
 * not qualify. "Source" describes a documented mechanism. "Untested" marks a particular
 * interpretation without a recorded real-world example. None validates a scoring threshold.
 */
interface Reference {
  label: string
  url: string
}

export interface SignalBasis {
  kind: 'Measured' | 'Source' | 'Untested'
  note: string
  reference: Reference
}

const measured = (note: string, reference: Reference): SignalBasis => ({ kind: 'Measured', note, reference })
const source = (note: string, reference: Reference): SignalBasis => ({ kind: 'Source', note, reference })
const untested = (note: string, reference: Reference): SignalBasis => ({ kind: 'Untested', note, reference })

const mdn = (label: string, path: string): Reference => ({ label: `MDN · ${label}`, url: `https://developer.mozilla.org/en-US/docs/Web/${path}` })
const api = (label: string, path: string) => mdn(label, `API/${path}`)
const header = (name: string) => mdn(name, `HTTP/Reference/Headers/${name}`)
const docs = 'https://github.com/RyanTippsTX/agent-stealth-bench/blob/main/docs'
const measurements = { label: 'Project measurements', url: `${docs}/advanced-signals.md#what-the-measurements-showed` }
const firstRuns = { label: 'Early benchmark runs', url: `${docs}/results.md#what-the-first-runs-against-real-agents-showed` }
const taskTests = { label: 'Task measurements', url: `${docs}/results.md#what-the-task-gained-afterwards` }
const deviceTests = { label: 'Browser comparison', url: `${docs}/device-fingerprinting.md#what-survived-on-a-test-machine` }
const tls = { label: 'Vercel · TLS fingerprints', url: 'https://vercel.com/docs/security/tls-fingerprints' }
const webrtc = { label: 'IETF · WebRTC IP address handling', url: 'https://www.rfc-editor.org/rfc/rfc8828' }

// The registry test checks that new and renamed signals have an explicit, reviewed entry.
export const SIGNAL_BASIS: Record<string, SignalBasis> = {
  ua_bot_keyword: source('HTTP defines the header. The keyword list is a local selection and can miss or misclassify clients.', header('User-Agent')),
  ua_headless: measured('A headless Chrome run included the marker. Other builds can report different names.', firstRuns),
  web_bot_auth: untested('This check reads selected fields from the Web Bot Auth draft. The project notes include no verified live agent signature.', {
    label: 'IETF · Web Bot Auth draft',
    url: 'https://datatracker.ietf.org/doc/draft-ietf-webbotauth-httpsig-protocol/',
  }),
  hdr_accept_language: source('HTTP defines several valid ways to express language preferences. The benchmark checks only a few common formats.', header('Accept-Language')),
  hdr_accept: source('Browsers document typical Accept values by request type. The format list used here is a benchmark choice.', header('Accept')),
  hdr_accept_encoding: source('HTTP defines the available encodings. Brotli support is optional.', header('Accept-Encoding')),
  hdr_sec_fetch: source('Fetch Metadata describes the request context. Browser support and available fields vary.', {
    label: 'W3C · Fetch Metadata',
    url: 'https://www.w3.org/TR/fetch-metadata/',
  }),
  hdr_client_hints: source('The browser controls which hints to share. The compatibility rules cover a subset of browsers and versions.', header('Sec-CH-UA')),
  hdr_shape: measured('Safari on a Mac and iPhone omitted Upgrade-Insecure-Requests in the project’s tests. Other versions may differ.', firstRuns),
  ip_reputation: measured('Published ranges were matched against sample addresses. The original tests did not verify the operator of a live request.', measurements),
  tls_fingerprint: measured('The project recorded fingerprints for several browsers and HTTP tools through Vercel. This covers a small set of versions.', tls),
  tls_vs_ua: measured('Chrome 159 and Firefox 160 shared a cipher list in Vercel captures. The cipher list alone cannot distinguish those browsers.', measurements),

  js_executes: source('This is a check for a message from the page. Message delivery also depends on the network.', api('Fetch API', 'Fetch_API')),
  loads_subresources: source('The test covers a small set of image requests. It cannot confirm that a browser rendered the page.', mdn('noscript', 'HTML/Reference/Elements/noscript')),
  cookie_kept: measured('The project compared browser visits with direct requests. It did not test every browser’s cookie policy.', measurements),
  ip_consistency: source('The project groups recorded requests by visit. An address and software label can be shared across clients.', header('User-Agent')),
  other_visits: measured('A test opened one link with an HTTP client and then completed it in Chrome. The two page loads were recorded separately.', measurements),
  ua_js_vs_http: source('Browsers expose the User-Agent to JavaScript. This check compares the two strings exactly.', api('User-Agent', 'Navigator/userAgent')),
  platform_consistency: source('Browsers document compatibility exceptions in platform reporting. This check uses a short list of expected combinations.', api('Platform', 'Navigator/platform')),
  touch_vs_ua: source('The browser reports input capabilities. Assigning them to mobile and desktop categories is an approximation.', api('Touch points', 'Navigator/maxTouchPoints')),
  timezone_vs_ip: source('The browser reports a time zone. The location estimate comes from a separate network lookup and can be inaccurate.', mdn('Resolved time zone', 'JavaScript/Reference/Global_Objects/Intl/DateTimeFormat/resolvedOptions')),
  locale_consistency: source('Language preferences can be reduced for privacy. This check compares only the primary language.', api('Language preferences', 'Navigator/languages')),
  tz_offset: measured('The project observed matching time zones and offsets. The original tests did not reproduce a mismatch on a device.', measurements),
  js_engine: measured('The project compared engine behavior on one Mac. The differences are implementation details that can change.', measurements),
  gpu_vs_os: measured('The original device tests covered matching renderer and platform readings only. Mismatches were tested with sample data.', measurements),
  fonts_vs_os: measured('The original browser tests covered matching fonts only. Mismatch examples use sample data.', measurements),
  voices_vs_os: measured('The project tested Apple voice names and a mismatch on macOS. The Windows names came from documentation.', measurements),
  http_version: measured('The original tests observed expected protocols only. The HTTP/1.x warning was tested with sample data.', api('Network protocol', 'PerformanceResourceTiming/nextHopProtocol')),

  webdriver: measured('The browser reported automated control in a headless Chrome test. The flag alone cannot distinguish a test from misuse.', api('WebDriver flag', 'Navigator/webdriver')),
  headless_js: source('The browser exposes a software label. Searching for a headless marker is a convention that depends on the browser build.', api('User-Agent', 'Navigator/userAgent')),
  automation_globals: untested('The name list is a project heuristic. Its ability to distinguish specific frameworks from other page code has not been established.', api('Window', 'Window')),
  cdp_detected: measured('Console reads changed with Playwright attached in Chrome 159. An earlier version of the test stopped working in Chrome 138.', measurements),
  native_tamper: source('JavaScript defines how functions are displayed. The benchmark uses that text and property details to look for changes.', mdn('Function source text', 'JavaScript/Reference/Global_Objects/Function/toString')),
  plugins: source('The plugin list now reflects built-in PDF support in many browsers. The list can be empty by design.', api('Browser plugins', 'Navigator/plugins')),
  languages_empty: source('Browsers document the preference list. The benchmark checks only whether it contains an entry.', api('Language preferences', 'Navigator/languages')),
  window_chrome: untested('This browser-specific object has no cross-browser guarantee. The project has no controlled comparison across Chromium distributions.', api('Window', 'Window')),
  permissions_quirk: source('The two permissions interfaces use different sets of possible answers. This combination is a benchmark heuristic.', api('Notification permission', 'Notification/permission_static')),
  webgl_renderer: measured('Browsers on one Mac reported different renderer names. Names alone cannot establish which hardware is installed.', deviceTests),
  window_geometry: measured('A browser window exceeded the emulated screen size in a Playwright test. The size allowances are approximate.', measurements),
  hardware: measured('Three browsers on the same Mac reported two different processor counts. The low-count warning is a benchmark choice.', deviceTests),
  chrome_build: source('The build comparison comes from documentation. The original project tests did not include Chrome for Testing or bundled Chromium.', {
    label: 'Chrome for Testing',
    url: 'https://developer.chrome.com/blog/chrome-for-testing/',
  }),
  media_devices: measured('The original tests saw a populated device list. The empty-list warning was tested with sample data.', api('Device enumeration', 'MediaDevices/enumerateDevices')),
  scope_consistency: measured('The original tests observed matching time zones in the page and worker. The mismatch case used sample data.', measurements),

  webrtc_address: measured('Chrome and Firefox returned addresses. The original comparison across different networks used sample addresses, without a live VPN test.', webrtc),
  webrtc_available: measured('The project observed both successful and restricted WebRTC readings in Chrome and Firefox. Device and network coverage was limited.', measurements),
  fp_canvas: measured('The canvas hash varied across Firefox sessions on the same Mac. One machine cannot establish how often values repeat.', deviceTests),
  fp_audio: measured('The project saw different audio hashes across browsers on one Mac. The sample is too small to assess uniqueness.', deviceTests),
  fp_webgl: measured('Browsers on the same Mac reported different graphics limits. A shared or different value has no score impact.', deviceTests),
  fp_gpu_math: measured('Three browsers on one Mac agreed. An iPhone also shared that value in a benchmark run.', firstRuns),
  fp_fonts: measured('A private Firefox window exposed fewer fonts on the same Mac. The count depends on which fonts are sampled.', deviceTests),

  event_trust: source('The DOM specification defines the event flag. It describes how the event was dispatched, without identifying who initiated it.', {
    label: 'DOM Standard · isTrusted',
    url: 'https://dom.spec.whatwg.org/#dom-event-istrusted',
  }),
  mouse_presence: measured('Some recorded browser agents clicked with little prior movement. The small sample cannot establish a typical human range.', firstRuns),
  mouse_path: measured('The project observed pointer paths in scripted tests. The numerical cutoffs have no population calibration.', measurements),
  click_precision: measured('Scripted tests recorded target offsets. The project has no representative distribution of where people click.', measurements),
  pointer_press: measured('Chrome tests found very short presses and some zero-pressure events. Trackpad tap timing was not established.', measurements),
  typing_rhythm: measured('Early runs showed short gaps and insertions without key events. The project did not calibrate these thresholds for dictation or swipe keyboards.', firstRuns),
  key_dwell: measured('The project recorded short key holds in browser automation. Physical keyboards and assistive input vary.', measurements),
  scroll_behavior: source('The browser reports scroll and input events separately. This check counts them without proving which event caused a scroll.', api('Scroll events', 'Document/scroll_event')),
  task_timing: untested('The timing cutoffs are benchmark choices. There is no representative study of how long people take to complete this task.', api('Browser timing', 'Performance/now')),
  focus_visibility: source('Browser visibility and focus are separate readings. Neither measures attention.', api('Page visibility', 'Page_Visibility_API')),
  agent_ui: measured('One extension run matched a container shape. The icon change and matches for other products were not confirmed in those tests.', firstRuns),
  press_and_hold: measured('Chrome tests covered pointer and keyboard holds and emulated touch. The original tests did not cover a physical phone or a screen reader.', taskTests),
  slider_drag: measured('Chrome tests covered scripted drags, emulated touch and keyboard input. The thresholds were chosen without a representative sample of human drags.', taskTests),
  honeypot_field: measured('Two scripted submissions filled this field. The three agents described in the early tests left it empty.', firstRuns),
  decoy_word: measured('Chrome and Firefox hid this word in the tested layout. The project checked the accessibility tree without running a screen reader.', measurements),
}
