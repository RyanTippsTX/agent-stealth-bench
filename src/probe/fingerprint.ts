import type { FingerprintData } from '~/lib/probe-types'
import { fnv } from './hash'
import { gpuMathSignature } from './gpu'

const NATIVE_RE = /\{\s*\[native code\]\s*\}\s*$/
function isNative(fn: unknown): boolean {
  if (typeof fn !== 'function') return true
  try {
    return NATIVE_RE.test(Function.prototype.toString.call(fn))
  } catch {
    return false
  }
}

export function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))])
}

const AUTOMATION_WINDOW_RE =
  /^(\$?cdc_|_selenium|__selenium|__webdriver|__driver_|__fxdriver|_Selenium_IDE|__playwright|__pw_|__pwInitScripts|playwright|puppeteer|__puppeteer|__nightmare|callPhantom|_phantom|phantom|domAutomation|__lastWatirAlert|__stagehand|webdriver|Cypress|__cypress|_WEBDRIVER_ELEM_CACHE|ChromeDriverw|awesomium)$/i

function automationGlobals(): string[] {
  const found = new Set<string>()
  try {
    for (const k of Object.getOwnPropertyNames(window)) {
      if (AUTOMATION_WINDOW_RE.test(k) || /^\$?cdc_|^__pw|__playwright|__puppeteer|__selenium|__webdriver|__stagehand/i.test(k)) found.add(`window.${k}`)
    }
  } catch {}
  try {
    for (const k of Object.getOwnPropertyNames(document)) {
      if (/\$?cdc_|\$chrome_asyncScriptInfo|__webdriver|__selenium|__driver|__fxdriver/i.test(k)) found.add(`document.${k}`)
    }
  } catch {}
  try {
    for (const a of ['webdriver', 'selenium', 'driver']) {
      if (document.documentElement.getAttribute(a) !== null) found.add(`<html ${a}>`)
    }
  } catch {}
  try {
    // Puppeteer/Playwright evaluate() scripts carry recognizable sourceURLs in stack traces
    const stack = new Error().stack ?? ''
    if (/__puppeteer_evaluation_script__|pptr:|playwright/i.test(stack)) found.add('stack:automation-sourceURL')
  } catch {}
  return Array.from(found)
}

const settle = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/**
 * Is a DevTools-protocol client listening to this page's console? Automation frameworks call
 * Runtime.enable, and from then on the browser serialises everything passed to console.* so it can
 * forward it. That serialising has side effects a page can count. With nothing attached, Chrome formats
 * no stack trace and reads an Error's `name` once (when the error is made); with a client attached it
 * formats the stack and reads `name` again.
 *
 * This replaces the well-known trap of a getter on an Error's `stack`: since Chrome 138 the console no
 * longer runs own-property getters while previewing its arguments, so that trap went silent.
 * Having DevTools open sets these off too, which is why the signal only warns.
 */
async function cdpTraps(): Promise<NonNullable<FingerprintData['cdp']>> {
  const out = { prepareStackTrace: 0, nameReads: 0 }
  const E = Error as unknown as { prepareStackTrace?: (err: Error, frames: unknown) => unknown }
  const had = Object.prototype.hasOwnProperty.call(Error, 'prepareStackTrace')
  const original = E.prepareStackTrace
  try {
    E.prepareStackTrace = function (err, frames) {
      out.prepareStackTrace++
      return typeof original === 'function' ? original.call(this, err, frames) : String(err)
    }
    console.debug(new Error('probe'))
    await settle(60)
  } catch {
  } finally {
    try {
      if (had) E.prepareStackTrace = original
      else delete E.prepareStackTrace
    } catch {}
  }
  try {
    class Probe extends Error {
      get name() {
        out.nameReads++
        return 'Error'
      }
    }
    console.debug(new Probe('probe'))
    await settle(60)
  } catch {}
  return out
}

/** Which JavaScript engine is running, from quirks a User-Agent override leaves alone. */
function engineTells(): NonNullable<FingerprintData['engine']> {
  const e = new Error('x')
  return {
    // "function eval() { [native code] }" is 33 characters in V8 and 37 (with line breaks) in SpiderMonkey and JavaScriptCore
    evalLength: String(globalThis.eval).length,
    // Firefox errors carry lineNumber, Safari's carry line, Chrome's neither
    errorLineNumber: 'lineNumber' in e,
    errorLine: 'line' in e,
    stackTraceLimit: 'stackTraceLimit' in Error,
  }
}

function codecSupport(): NonNullable<FingerprintData['codecs']> {
  const v = document.createElement('video')
  return {
    h264: v.canPlayType('video/mp4; codecs="avc1.42E01E"'),
    aac: v.canPlayType('audio/mp4; codecs="mp4a.40.2"'),
  }
}

async function mediaDeviceKinds(): Promise<FingerprintData['mediaDevices']> {
  try {
    if (!navigator.mediaDevices?.enumerateDevices) return null
    const list = await withTimeout<MediaDeviceInfo[] | null>(navigator.mediaDevices.enumerateDevices(), 800, null)
    if (!list) return null
    const out = { audioinput: 0, audiooutput: 0, videoinput: 0 }
    for (const d of list) if (d.kind in out) out[d.kind]++
    return out
  } catch {
    return null
  }
}

function navEntry(): FingerprintData['nav'] {
  try {
    const n = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    return n ? { nextHopProtocol: n.nextHopProtocol, transferSize: n.transferSize, type: n.type } : null
  } catch {
    return null
  }
}

function nativeTamper(): string[] {
  const out: string[] = []
  const check = (label: string, fn: unknown) => {
    if (!isNative(fn)) out.push(label)
  }
  try {
    check('Function.prototype.toString', Function.prototype.toString)
    const nav = Object.getPrototypeOf(navigator)
    for (const prop of ['webdriver', 'plugins', 'languages', 'hardwareConcurrency', 'userAgent', 'platform', 'deviceMemory']) {
      const d = Object.getOwnPropertyDescriptor(nav, prop)
      if (d?.get) check(`navigator.${prop} getter`, d.get)
      if (Object.getOwnPropertyDescriptor(navigator, prop)) out.push(`navigator.${prop} (own property)`)
    }
    if (navigator.permissions) check('permissions.query', navigator.permissions.query)
    check('HTMLCanvasElement.toDataURL', HTMLCanvasElement.prototype.toDataURL)
    check('CanvasRenderingContext2D.getImageData', CanvasRenderingContext2D.prototype.getImageData)
    if (typeof WebGLRenderingContext !== 'undefined') check('WebGLRenderingContext.getParameter', WebGLRenderingContext.prototype.getParameter)
    check('Date.getTimezoneOffset', Date.prototype.getTimezoneOffset)
    check('Intl.DateTimeFormat.resolvedOptions', Intl.DateTimeFormat.prototype.resolvedOptions)
  } catch (e) {
    out.push(`error:${(e as Error).message}`)
  }
  return out
}

function webdriverDescriptor(): FingerprintData['webdriverDescriptor'] {
  try {
    if (Object.getOwnPropertyDescriptor(navigator, 'webdriver')) return 'own-property'
    const d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(navigator), 'webdriver')
    if (!d) return 'missing'
    if (d.get && !isNative(d.get)) return 'patched-getter'
    return 'prototype-native'
  } catch {
    return 'missing'
  }
}

export function webglInfo(): { info: FingerprintData['webgl']; hash: string | null } {
  try {
    const canvas = document.createElement('canvas')
    const gl = (canvas.getContext('webgl') || canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null
    if (!gl) return { info: { error: 'no WebGL context' }, hash: null }
    const dbg = gl.getExtension('WEBGL_debug_renderer_info')
    const info = {
      vendor: String(gl.getParameter(gl.VENDOR)),
      renderer: String(gl.getParameter(gl.RENDERER)),
      version: String(gl.getParameter(gl.VERSION)),
      unmaskedVendor: dbg ? String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL)) : undefined,
      unmaskedRenderer: dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : undefined,
    }
    const params = [
      gl.MAX_TEXTURE_SIZE, gl.MAX_RENDERBUFFER_SIZE, gl.MAX_VERTEX_ATTRIBS, gl.MAX_VARYING_VECTORS,
      gl.MAX_VERTEX_UNIFORM_VECTORS, gl.MAX_FRAGMENT_UNIFORM_VECTORS, gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS,
      gl.SHADING_LANGUAGE_VERSION, gl.ALIASED_LINE_WIDTH_RANGE, gl.ALIASED_POINT_SIZE_RANGE, gl.MAX_VIEWPORT_DIMS,
    ].map((p) => {
      const v = gl.getParameter(p)
      return v && typeof v === 'object' && 'length' in v ? Array.from(v as ArrayLike<number>).join('x') : String(v)
    })
    const exts = (gl.getSupportedExtensions() ?? []).join(',')
    return { info, hash: fnv(`${JSON.stringify(info)}|${params.join('|')}|${exts}`) }
  } catch (e) {
    return { info: { error: (e as Error).message }, hash: null }
  }
}

export function canvasHash(): string | null {
  try {
    const c = document.createElement('canvas')
    c.width = 280
    c.height = 60
    const ctx = c.getContext('2d')
    if (!ctx) return null
    ctx.textBaseline = 'alphabetic'
    ctx.fillStyle = '#f60'
    ctx.fillRect(125, 1, 62, 20)
    ctx.fillStyle = '#069'
    ctx.font = '15px "Arial"'
    ctx.fillText('agent-stealth-bench 😃 ∑', 2, 15)
    ctx.fillStyle = 'rgba(102, 204, 0, 0.7)'
    ctx.font = '18px "Times New Roman"'
    ctx.fillText('Cwm fjordbank glyphs vext quiz', 4, 45)
    ctx.beginPath()
    ctx.arc(240, 30, 18, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(255,0,255,0.5)'
    ctx.fill()
    const url = c.toDataURL()
    if (url.length < 200) return null
    return fnv(url)
  } catch {
    return null
  }
}

export async function audioHash(): Promise<string | null> {
  try {
    const AC = (window as any).OfflineAudioContext || (window as any).webkitOfflineAudioContext
    if (!AC) return null
    const ctx = new AC(1, 5000, 44100)
    const osc = ctx.createOscillator()
    osc.type = 'triangle'
    osc.frequency.value = 10000
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -50
    comp.knee.value = 40
    comp.ratio.value = 12
    comp.attack.value = 0
    comp.release.value = 0.25
    osc.connect(comp)
    comp.connect(ctx.destination)
    osc.start(0)
    const buf: AudioBuffer = await withTimeout(ctx.startRendering(), 1500, null as any)
    if (!buf) return null
    const data = buf.getChannelData(0)
    let sum = 0
    for (let i = 4500; i < 5000; i++) sum += Math.abs(data[i])
    return fnv(sum.toString())
  } catch {
    return null
  }
}

export const FONT_CANDIDATES = [
  'Arial', 'Helvetica Neue', 'Times New Roman', 'Courier New', 'Georgia', 'Verdana', 'Tahoma', 'Trebuchet MS',
  'Segoe UI', 'Calibri', 'Cambria', 'Consolas', 'Candara', 'Franklin Gothic Medium', 'Palatino Linotype',
  'Menlo', 'Monaco', 'SF Pro Text', 'Avenir', 'Futura', 'Gill Sans', 'Optima', 'Lucida Grande',
  'Roboto', 'Noto Sans', 'Ubuntu', 'DejaVu Sans', 'Liberation Sans', 'Cantarell', 'Droid Sans',
]

export function detectFonts(candidates: readonly string[] = FONT_CANDIDATES): string[] {
  try {
    const c = document.createElement('canvas')
    const ctx = c.getContext('2d')
    if (!ctx) return []
    const sample = 'mmmmmmmmmmlliWWW@#0123'
    const bases = ['monospace', 'serif', 'sans-serif']
    const baseW = bases.map((b) => {
      ctx.font = `72px ${b}`
      return ctx.measureText(sample).width
    })
    return candidates.filter((f) =>
      bases.some((b, i) => {
        ctx.font = `72px "${f}", ${b}`
        return ctx.measureText(sample).width !== baseW[i]
      }),
    )
  } catch {
    return []
  }
}

function iframeProbe(): FingerprintData['iframe'] {
  try {
    const f = document.createElement('iframe')
    f.style.display = 'none'
    f.setAttribute('aria-hidden', 'true')
    document.body.appendChild(f)
    const w = f.contentWindow as any
    const out = { webdriver: w?.navigator?.webdriver ?? null, ua: String(w?.navigator?.userAgent ?? ''), hasWindowChrome: !!w?.chrome }
    f.remove()
    return out
  } catch (e) {
    return { webdriver: null, ua: '', hasWindowChrome: false, error: (e as Error).message }
  }
}

function workerProbe(): Promise<FingerprintData['worker']> {
  return withTimeout(
    new Promise<FingerprintData['worker']>((resolve) => {
      try {
        const src = 'var tz="";try{tz=Intl.DateTimeFormat().resolvedOptions().timeZone}catch(e){}postMessage({ua:navigator.userAgent,hardwareConcurrency:navigator.hardwareConcurrency||null,languages:Array.from(navigator.languages||[]),platform:navigator.platform||"",timezone:tz})'
        const url = URL.createObjectURL(new Blob([src], { type: 'application/javascript' }))
        const w = new Worker(url)
        w.onmessage = (e) => {
          resolve(e.data)
          w.terminate()
          URL.revokeObjectURL(url)
        }
        w.onerror = (e) => resolve({ ua: '', hardwareConcurrency: null, languages: [], platform: '', error: String(e.message || 'worker error') })
      } catch (e) {
        resolve({ ua: '', hardwareConcurrency: null, languages: [], platform: '', error: (e as Error).message })
      }
    }),
    1500,
    { ua: '', hardwareConcurrency: null, languages: [], platform: '', error: 'timeout' },
  )
}

export async function collectFingerprint(): Promise<FingerprintData> {
  const t0 = performance.now()
  const errors: string[] = []
  const nav = navigator as any
  const safe = <T, F>(fn: () => T, fallback: F): T | F => {
    try {
      return fn()
    } catch (e) {
      errors.push((e as Error).message)
      return fallback
    }
  }
  const visibilityAtLoad = document.visibilityState
  const hasFocusAtLoad = document.hasFocus()

  let uaData: FingerprintData['uaData'] = null
  if (nav.userAgentData) {
    uaData = { brands: nav.userAgentData.brands ?? [], mobile: !!nav.userAgentData.mobile, platform: nav.userAgentData.platform ?? '' }
    try {
      uaData.highEntropy = await withTimeout(
        nav.userAgentData.getHighEntropyValues(['platformVersion', 'architecture', 'model', 'bitness', 'fullVersionList']),
        800,
        null,
      )
    } catch {}
  }

  let permissionsNotifications: string | null = null
  try {
    const st = await withTimeout(navigator.permissions.query({ name: 'notifications' as PermissionName }), 800, null as any)
    permissionsNotifications = st?.state ?? null
  } catch {}

  const [cdp, audio, worker, mediaDevices] = await Promise.all([cdpTraps(), audioHash(), workerProbe(), mediaDeviceKinds()])
  const gl = webglInfo()
  const mq = (q: string) => safe(() => window.matchMedia(q).matches, false)
  const chromeObj = (window as any).chrome

  return {
    ua: navigator.userAgent,
    uaData,
    platform: navigator.platform,
    vendor: navigator.vendor,
    language: navigator.language,
    languages: Array.from(navigator.languages ?? []),
    webdriver: nav.webdriver ?? null,
    webdriverDescriptor: webdriverDescriptor(),
    pluginsLength: safe(() => navigator.plugins.length, -1),
    mimeTypesLength: safe(() => navigator.mimeTypes.length, -1),
    pdfViewerEnabled: nav.pdfViewerEnabled ?? null,
    hasWindowChrome: !!chromeObj,
    chromeKeys: chromeObj ? safe(() => Object.keys(chromeObj), []) : [],
    notificationPermission: typeof Notification !== 'undefined' ? Notification.permission : null,
    permissionsNotifications,
    webgl: gl.info,
    screen: { width: screen.width, height: screen.height, availWidth: screen.availWidth, availHeight: screen.availHeight, colorDepth: screen.colorDepth },
    window: { innerWidth, innerHeight, outerWidth, outerHeight, screenX, screenY },
    devicePixelRatio: window.devicePixelRatio,
    hardwareConcurrency: navigator.hardwareConcurrency ?? null,
    deviceMemory: nav.deviceMemory ?? null,
    timezone: safe(() => Intl.DateTimeFormat().resolvedOptions().timeZone, ''),
    timezoneOffset: new Date().getTimezoneOffset(),
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    pointerFine: mq('(any-pointer: fine)'),
    pointerCoarse: mq('(any-pointer: coarse)'),
    hover: mq('(any-hover: hover)'),
    automationGlobals: automationGlobals(),
    cdp,
    nativeTamper: nativeTamper(),
    iframe: iframeProbe(),
    worker,
    engine: safe(engineTells, undefined),
    codecs: safe(codecSupport, undefined),
    mediaDevices,
    nav: navEntry(),
    https: location.protocol === 'https:',
    collectedAt: Date.now(),
    canvasHash: canvasHash(),
    audioHash: audio,
    webglHash: gl.hash,
    gpuMath: safe(() => gpuMathSignature()?.hash ?? null, null),
    fonts: detectFonts(),
    fontsProbed: FONT_CANDIDATES.length,
    cookieEnabled: navigator.cookieEnabled,
    doNotTrack: navigator.doNotTrack ?? null,
    connection: nav.connection ? { effectiveType: nav.connection.effectiveType, rtt: nav.connection.rtt, downlink: nav.connection.downlink } : null,
    historyLength: history.length,
    visibilityAtLoad,
    hasFocusAtLoad,
    errors,
    durationMs: Math.round(performance.now() - t0),
  }
}
