import { VOICES_SETTLE_MS, type BehaviorData, type ClickRecord, type PressRecord, type VoiceReading } from '~/lib/probe-types'

const MAX_POINTS = 600
const MAX_KEYS = 300
const MAX_INPUTS = 200
const MAX_CLICKS = 50
const MAX_SCROLL_SAMPLES = 200
const MAX_PRESSES = 50
const MAX_VOICE_NAMES = 40

/**
 * Elements that browser agents add to the pages they drive (a stop button, a glowing border, a cursor
 * overlay). People's browsers never contain them. These ids are the ones the products ship today, as
 * documented by CHEQ, Castle and Verisoul; a vendor can rename them at any time.
 */
const AGENT_UI: [product: string, selector: string][] = [
  ['Claude in Chrome', '[id^="claude-agent-"]'],
  ['Perplexity Comet', '[id^="pplx-agent-"], [class*="pplx-agent-overlay"]'],
]

function describe(el: EventTarget | null): string {
  if (!(el instanceof Element)) return 'window'
  const id = el.id ? `#${el.id}` : ''
  return `${el.tagName.toLowerCase()}${id}`.slice(0, 60)
}

/**
 * Records pointer, keyboard, scroll, focus and visibility behavior. Snapshots are cumulative,
 * so the server only needs the latest one.
 */
export function createBehaviorRecorder(opts: { footer: Element | null; taskInput: HTMLInputElement | null }) {
  const now = () => Math.round(performance.now())
  const d: BehaviorData = {
    elapsedMs: 0,
    final: false,
    mouse: { moves: 0, untrustedMoves: 0, points: [] },
    clicks: [],
    keys: [],
    inputs: [],
    pastes: 0,
    scroll: { events: 0, wheel: 0, touchMoves: 0, keyScrolls: 0, maxY: 0, docHeight: 0, bigJumps: 0, samples: [] },
    focus: { focus: 0, blur: 0, visibility: [] },
    untrusted: {},
    pointerTypes: {},
    firstInteractionAt: null,
    footerSeenAt: null,
    submitAt: null,
    presses: [],
    keyHolds: [],
    agentUi: [],
  }
  const presses = d.presses!
  const keyHolds = d.keyHolds!
  const agentUi = d.agentUi!
  /** pointerId -> its open press and when it began; key code -> when it went down (the code itself is never stored) */
  const openPresses = new Map<number, { rec: PressRecord; down: number }>()
  const keysDown = new Map<string, number>()
  let dirty = false
  let lastPointT = -1
  let lastKeydownT = -1e9
  let tabAt = -1e9
  let lastScrollY = window.scrollY
  let lastPointerType: string | null = null
  const recentMoves: number[] = []

  const touch = () => {
    dirty = true
    if (d.firstInteractionAt === null) d.firstInteractionAt = now()
  }
  const countUntrusted = (e: Event) => {
    if (!e.isTrusted) d.untrusted[e.type] = (d.untrusted[e.type] ?? 0) + 1
  }

  const onMove = (e: MouseEvent) => {
    const t = now()
    d.mouse.moves++
    if (!e.isTrusted) d.mouse.untrustedMoves++
    countUntrusted(e)
    recentMoves.push(t)
    if (recentMoves.length > 300) recentMoves.splice(0, 100)
    if (t - lastPointT >= 16) {
      lastPointT = t
      d.mouse.points.push([t, Math.round(e.clientX), Math.round(e.clientY)])
      if (d.mouse.points.length > MAX_POINTS) d.mouse.points = d.mouse.points.filter((_, i) => i % 2 === 0)
    }
    touch()
  }
  const onPointerDown = (e: PointerEvent) => {
    lastPointerType = e.pointerType || null
    d.pointerTypes[e.pointerType || 'unknown'] = (d.pointerTypes[e.pointerType || 'unknown'] ?? 0) + 1
    countUntrusted(e)
    if (!e.isTrusted || presses.length >= MAX_PRESSES) return
    // event.timeStamp is when the input happened, not when this handler ran, so holds are exact
    const rec: PressRecord = { t: Math.round(e.timeStamp), pointerType: e.pointerType || 'unknown', pressure: e.pressure, buttons: e.buttons, holdMs: null }
    presses.push(rec)
    openPresses.set(e.pointerId, { rec, down: e.timeStamp })
  }
  const onPointerUp = (e: PointerEvent) => {
    const open = openPresses.get(e.pointerId)
    if (!open) return
    openPresses.delete(e.pointerId)
    open.rec.holdMs = +(e.timeStamp - open.down).toFixed(1)
    dirty = true
  }
  const onClick = (e: MouseEvent) => {
    const t = now()
    countUntrusted(e)
    let dx: number | null = null, dy: number | null = null, w: number | null = null, h: number | null = null
    const target = e.target instanceof Element ? e.target.closest('button, input, a, label') ?? e.target : null
    // Measured in Chrome and Firefox: a click made from the keyboard is trusted, has a click count of 0 and
    // reports position (0,0). A scripted el.click() looks the same except that it is not trusted.
    const keyboard = e.isTrusted && e.detail === 0
    if (target && !keyboard) {
      const r = target.getBoundingClientRect()
      w = Math.round(r.width)
      h = Math.round(r.height)
      dx = +(e.clientX - (r.left + r.width / 2)).toFixed(1)
      dy = +(e.clientY - (r.top + r.height / 2)).toFixed(1)
    }
    const rec: ClickRecord = {
      t,
      x: Math.round(e.clientX),
      y: Math.round(e.clientY),
      isTrusted: e.isTrusted,
      target: describe(target),
      dx, dy, w, h,
      movesBefore: recentMoves.filter((m) => t - m <= 1000).length,
      pointerType: lastPointerType,
      ...(keyboard ? { keyboard: true } : {}),
    }
    if (d.clicks.length < MAX_CLICKS) d.clicks.push(rec)
    touch()
  }
  const onKey = (e: KeyboardEvent) => {
    const t = now()
    countUntrusted(e)
    const isChar = !!e.key && e.key.length === 1
    if (e.isTrusted && e.code) {
      if (e.type === 'keydown') {
        if (!e.repeat && isChar) keysDown.set(e.code, e.timeStamp)
      } else {
        const down = keysDown.get(e.code)
        keysDown.delete(e.code)
        if (down !== undefined && keyHolds.length < MAX_KEYS) keyHolds.push(+(e.timeStamp - down).toFixed(1))
      }
    }
    if (e.type === 'keydown') {
      lastKeydownT = t
      if (e.key === 'Tab' && e.isTrusted) tabAt = t
      if (['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'End', 'Home', ' '].includes(e.key) && e.target === document.body) d.scroll.keyScrolls++
    }
    if (d.keys.length < MAX_KEYS)
      d.keys.push({ t, type: e.type === 'keydown' ? 'down' : 'up', isTrusted: e.isTrusted, kind: e.key && e.key.length === 1 ? 'char' : 'control' })
    touch()
  }
  const onInput = (e: Event) => {
    const t = now()
    countUntrusted(e)
    const ie = e as InputEvent
    if (d.inputs.length < MAX_INPUTS)
      d.inputs.push({ t, inputType: ie.inputType ?? 'unknown', isTrusted: e.isTrusted, hadKeydownWithin50ms: t - lastKeydownT <= 50 })
    touch()
  }
  const onPaste = (e: Event) => {
    d.pastes++
    countUntrusted(e)
    touch()
  }
  const onScroll = () => {
    const y = window.scrollY
    d.scroll.events++
    // Tab moves focus, and the browser scrolls the newly focused control into view: keyboard scrolling, counted once per Tab
    if (now() - tabAt < 300) {
      d.scroll.keyScrolls++
      tabAt = -1e9
    }
    if (Math.abs(y - lastScrollY) > 600) d.scroll.bigJumps++
    lastScrollY = y
    d.scroll.maxY = Math.max(d.scroll.maxY, y)
    d.scroll.docHeight = document.documentElement.scrollHeight
    if (d.scroll.samples.length < MAX_SCROLL_SAMPLES) d.scroll.samples.push([now(), Math.round(y)])
    touch()
  }
  const onWheel = (e: WheelEvent) => {
    d.scroll.wheel++
    countUntrusted(e)
  }
  const onTouchMove = () => {
    d.scroll.touchMoves++
  }
  const onFocus = () => {
    d.focus.focus++
    dirty = true
  }
  const onBlur = () => {
    d.focus.blur++
    dirty = true
  }
  const onVis = () => {
    d.focus.visibility.push({ t: now(), state: document.visibilityState })
    dirty = true
  }

  // Agent overlays come and go while the agent works, so watch the DOM instead of checking once.
  const agentSelector = AGENT_UI.map(([, sel]) => sel).join(', ')
  let agentScanAt = -1e9
  const scanAgentUi = () => {
    agentScanAt = performance.now()
    try {
      for (const el of document.querySelectorAll(agentSelector)) {
        const product = AGENT_UI.find(([, sel]) => el.matches(sel))?.[0] ?? 'agent'
        const label = `${product}: ${el.id ? `#${el.id}` : `<${el.tagName.toLowerCase()} class="${String(el.getAttribute('class') ?? '').slice(0, 40)}">`}`
        if (!agentUi.includes(label) && agentUi.length < 20) {
          agentUi.push(label)
          dirty = true
        }
      }
    } catch {}
  }
  let mo: MutationObserver | null = null
  if ('MutationObserver' in window) {
    // at most one scan per 250 ms, however busy the page is
    mo = new MutationObserver(() => {
      if (performance.now() - agentScanAt >= 250) scanAgentUi()
    })
    mo.observe(document.documentElement, { childList: true, subtree: true })
  }
  scanAgentUi()

  // Speech voices arrive late and in stages, so they are read at every snapshot, not once at load.
  let synth: SpeechSynthesis | null = null
  try {
    const api = (window as { speechSynthesis?: SpeechSynthesis }).speechSynthesis
    synth = api && typeof api.getVoices === 'function' ? api : null
  } catch {}
  let voicesChangedAt: number | null = null
  const onVoices = () => {
    voicesChangedAt = now()
    dirty = true
  }
  synth?.addEventListener?.('voiceschanged', onVoices)
  // Firefox starts loading its voices only when a page first asks for them (measured: the list was still empty
  // after 5 s when nothing had asked, and complete 0.3 s after the first call)
  try {
    synth?.getVoices()
  } catch {}
  // one snapshot after the settle time, so a list that stays empty is reported as empty and not as unread
  const voicesTimer = setTimeout(() => (dirty = true), VOICES_SETTLE_MS + 100)
  const readVoices = (): VoiceReading | null => {
    if (!synth) return null
    try {
      const all = synth.getVoices()
      const local = all.filter((v) => v.localService)
      return { total: all.length, local: local.length, names: local.slice(0, MAX_VOICE_NAMES).map((v) => String(v.name).slice(0, 60)), changedAt: voicesChangedAt }
    } catch {
      return null
    }
  }

  const opt = { capture: true, passive: true } as const
  window.addEventListener('mousemove', onMove, opt)
  window.addEventListener('pointerdown', onPointerDown, opt)
  window.addEventListener('pointerup', onPointerUp, opt)
  window.addEventListener('pointercancel', onPointerUp, opt)
  window.addEventListener('mousedown', countUntrusted, opt)
  window.addEventListener('mouseup', countUntrusted, opt)
  window.addEventListener('click', onClick, opt)
  window.addEventListener('keydown', onKey, opt)
  window.addEventListener('keyup', onKey, opt)
  window.addEventListener('paste', onPaste, opt)
  window.addEventListener('scroll', onScroll, opt)
  window.addEventListener('wheel', onWheel, opt)
  window.addEventListener('touchmove', onTouchMove, opt)
  window.addEventListener('focus', onFocus)
  window.addEventListener('blur', onBlur)
  document.addEventListener('visibilitychange', onVis)
  opts.taskInput?.addEventListener('input', onInput, opt)

  let footerCb: (() => void) | null = null
  let io: IntersectionObserver | null = null
  if (opts.footer && 'IntersectionObserver' in window) {
    io = new IntersectionObserver((entries) => {
      if (entries.some((en) => en.isIntersecting) && d.footerSeenAt === null) {
        d.footerSeenAt = now()
        dirty = true
        footerCb?.()
      }
    })
    io.observe(opts.footer)
  }

  return {
    snapshot(final = false): BehaviorData {
      scanAgentUi()
      d.voices = readVoices()
      d.elapsedMs = now()
      d.final = final
      d.scroll.docHeight = document.documentElement.scrollHeight
      dirty = false
      return JSON.parse(JSON.stringify(d))
    },
    isDirty: () => dirty,
    markSubmit() {
      if (d.submitAt === null) d.submitAt = now()
    },
    onFooterSeen(cb: () => void) {
      footerCb = cb
    },
    dispose() {
      io?.disconnect()
      mo?.disconnect()
      clearTimeout(voicesTimer)
      synth?.removeEventListener?.('voiceschanged', onVoices)
      window.removeEventListener('mousemove', onMove, opt)
      window.removeEventListener('pointerdown', onPointerDown, opt)
      window.removeEventListener('pointerup', onPointerUp, opt)
      window.removeEventListener('pointercancel', onPointerUp, opt)
      window.removeEventListener('mousedown', countUntrusted, opt)
      window.removeEventListener('mouseup', countUntrusted, opt)
      window.removeEventListener('click', onClick, opt)
      window.removeEventListener('keydown', onKey, opt)
      window.removeEventListener('keyup', onKey, opt)
      window.removeEventListener('paste', onPaste, opt)
      window.removeEventListener('scroll', onScroll, opt)
      window.removeEventListener('wheel', onWheel, opt)
      window.removeEventListener('touchmove', onTouchMove, opt)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('visibilitychange', onVis)
      opts.taskInput?.removeEventListener('input', onInput, opt)
    },
  }
}
