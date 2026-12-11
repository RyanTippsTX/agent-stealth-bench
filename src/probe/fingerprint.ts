import type { FingerprintData } from '~/lib/probe-types'
import { fnv } from './hash'

const NATIVE_RE = /\{\s*\[native code\]\s*\}\s*$/
function isNative(fn: unknown): boolean {
  if (typeof fn !== 'function') return true
  try {
    return NATIVE_RE.test(Function.prototype.toString.call(fn))
  } catch {
    return false
  }
}

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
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

function cdpStackTrap(): Promise<boolean> {
  return new Promise((resolve) => {
    let hit = false
    try {
      const e = new Error('probe')
      Object.defineProperty(e, 'stack', {
        configurable: true,
        get() {
          hit = true
          return ''
        },
      })
      // Only serialized (and thus the getter only runs) when CDP Runtime / DevTools is listening.
      console.debug(e)
    } catch {}
    setTimeout(() => resolve(hit), 50)
  })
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

function webglInfo(): { info: FingerprintData['webgl']; hash: string | null } {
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

function canvasHash(): string | null {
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

async function audioHash(): Promise<string | null> {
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

const FONT_CANDIDATES = [
  'Arial', 'Helvetica Neue', 'Times New Roman', 'Courier New', 'Georgia', 'Verdana', 'Tahoma', 'Trebuchet MS',
  'Segoe UI', 'Calibri', 'Cambria', 'Consolas', 'Candara', 'Franklin Gothic Medium', 'Palatino Linotype',
  'Menlo', 'Monaco', 'SF Pro Text', 'Avenir', 'Futura', 'Gill Sans', 'Optima', 'Lucida Grande',
  'Roboto', 'Noto Sans', 'Ubuntu', 'DejaVu Sans', 'Liberation Sans', 'Cantarell', 'Droid Sans',
]

function detectFonts(): string[] {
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
    return FONT_CANDIDATES.filter((f) =>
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
        const src = 'postMessage({ua:navigator.userAgent,hardwareConcurrency:navigator.hardwareConcurrency||null,languages:Array.from(navigator.languages||[]),platform:navigator.platform||""})'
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
  const safe = <T,>(fn: () => T, fallback: T): T => {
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

  const [trap, audio, worker] = await Promise.all([cdpStackTrap(), audioHash(), workerProbe()])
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
    cdpStackTrap: trap,
    nativeTamper: nativeTamper(),
    iframe: iframeProbe(),
    worker,
    canvasHash: canvasHash(),
    audioHash: audio,
    webglHash: gl.hash,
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
