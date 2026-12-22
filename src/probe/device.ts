/**
 * Measures the attributes the /fingerprint demo compares across browsers. Runs in the page; what the
 * measurements mean, and which of them survive a change of browser, is in lib/device-id.ts.
 */
import { DEVICE_FONTS, type DeviceRaw } from '~/lib/device-id'
import { audioHash, canvasHash, detectFonts, webglInfo } from './fingerprint'
import { gpuMathSignature } from './gpu'
import { fnv } from './hash'

const media = (q: string) => {
  try {
    return matchMedia(q).matches
  } catch {
    return false
  }
}

function safe<T, F>(fn: () => T, fallback: F): T | F {
  try {
    return fn()
  } catch {
    return fallback
  }
}

/**
 * Infinity minus infinity gives "not a number", and processors disagree on its sign bit: x86 sets it,
 * ARM leaves it clear. Reading the value's top byte back tells them apart (255 or 127).
 */
function archByte(): number {
  const f = new Float32Array(1)
  const bytes = new Uint8Array(f.buffer)
  f[0] = Infinity
  f[0] = f[0] - f[0]
  return bytes[3]
}

/** The sound output the OS has selected. Creating a context plays nothing and needs no permission. */
function audioHardware(): DeviceRaw['audio'] {
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AC) return null
  const ctx = new AC()
  const out = { sampleRate: ctx.sampleRate, maxChannelCount: ctx.destination.maxChannelCount }
  void ctx.close().catch(() => undefined)
  return out
}

/** Each JavaScript engine ships its own maths library, and they round the hard cases differently. */
function mathHash(): string {
  const m = Math
  return fnv(
    [
      m.tan(-1e300), m.sinh(1), m.cosh(10), m.tanh(0.5), m.expm1(1), m.log1p(10), m.atanh(0.5), m.asinh(1), m.acosh(1e300),
      m.cbrt(100), m.pow(m.PI, -100), m.exp(1), m.sin(1e21), m.cos(-1e300), m.atan2(0.5, 3),
    ].join(','),
  )
}

/**
 * The operating system's text-to-speech voices, by name. Browsers add cloud voices of their own on top
 * (Chrome's "Google …" ones), which are left out.
 *
 * The list arrives late and in stages: measured in Chrome, the cloud voices come after about 30 ms and
 * the OS ones after about 1.8 s. So this waits until OS voices have arrived and the list has stopped
 * changing, and the page fills them in after everything else.
 */
export function collectVoices(maxMs = 3500, quietMs = 400): Promise<string[] | null> {
  return new Promise((resolve) => {
    let synth: SpeechSynthesis | undefined
    try {
      synth = window.speechSynthesis
    } catch {}
    if (!synth?.getVoices) return resolve(null)
    const s = synth
    const names = () => s.getVoices().filter((v) => v.localService).map((v) => v.name)
    let quiet: ReturnType<typeof setTimeout> | undefined
    const finish = () => {
      clearTimeout(quiet)
      clearTimeout(deadline)
      s.removeEventListener?.('voiceschanged', onChange)
      const found = safe(names, [])
      resolve(found.length ? found : null)
    }
    const onChange = () => {
      clearTimeout(quiet)
      if (safe(names, []).length) quiet = setTimeout(finish, quietMs)
    }
    const deadline = setTimeout(finish, maxMs)
    s.addEventListener?.('voiceschanged', onChange)
    onChange()
  })
}

/** Everything but the voices, which arrive later: see collectVoices(). */
export async function collectDevice(): Promise<DeviceRaw> {
  const gl = safe(webglInfo, null)
  const info = gl?.info && !('error' in gl.info && gl.info.error) ? gl.info : null
  return {
    ua: navigator.userAgent,
    platform: navigator.platform ?? '',
    brave: 'brave' in navigator,
    archByte: safe(archByte, 0),
    cores: navigator.hardwareConcurrency ?? null,
    deviceMemory: (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null,
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    screen: { width: screen.width, height: screen.height, colorDepth: screen.colorDepth, dpr: window.devicePixelRatio || 1 },
    timezone: safe(() => Intl.DateTimeFormat().resolvedOptions().timeZone, ''),
    languages: Array.from(navigator.languages ?? [navigator.language].filter(Boolean)),
    webgl: info
      ? { vendor: info.unmaskedVendor ?? info.vendor ?? '', renderer: info.unmaskedRenderer ?? info.renderer ?? '', paramsHash: gl?.hash ?? null }
      : null,
    gpuMath: safe(gpuMathSignature, null),
    audio: safe(audioHardware, null),
    display: {
      gamut: media('(color-gamut: rec2020)') ? 'rec2020' : media('(color-gamut: p3)') ? 'p3' : media('(color-gamut: srgb)') ? 'srgb' : null,
      hdr: media('(dynamic-range: high)'),
    },
    prefs: {
      dark: media('(prefers-color-scheme: dark)'),
      reducedMotion: media('(prefers-reduced-motion: reduce)'),
      moreContrast: media('(prefers-contrast: more)'),
      forcedColors: media('(forced-colors: active)'),
      finePointer: media('(any-pointer: fine)'),
      hover: media('(any-hover: hover)'),
    },
    fonts: detectFonts(DEVICE_FONTS),
    voices: null,
    canvasHash: canvasHash(),
    audioHash: await audioHash(),
    mathHash: safe(mathHash, ''),
  }
}
