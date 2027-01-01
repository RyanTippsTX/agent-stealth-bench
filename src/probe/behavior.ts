import { VOICES_SETTLE_MS, voicesSettled, type BehaviorData, type ClickRecord, type HoldAttempt, type PressRecord, type SlideAttempt, type VoiceReading } from '~/lib/probe-types'

const MAX_POINTS = 600
const MAX_KEYS = 300
const MAX_INPUTS = 200
const MAX_CLICKS = 50
const MAX_SCROLL_SAMPLES = 200
const MAX_PRESSES = 50
const MAX_VOICE_NAMES = 40

/**
 * Elements that browser agents add to the pages they drive (a stop button, a glowing border, a cursor
 * overlay). People's browsers never contain them. These ids are the ones the products have shipped, as
 * documented by CHEQ, Castle and Verisoul; a vendor can rename or hide them at any time (see BY_SHAPE).
 */
const AGENT_UI: [product: string, selector: string][] = [
  ['Claude in Chrome', '[id^="claude-agent-"]'],
  ['Perplexity Comet', '[id^="pplx-agent-"], [class*="pplx-agent-overlay"]'],
]

/**
 * Marks a finding that was recognised by its shape and not by a name. Claude in Chrome stopped leaving
 * named elements in the page: version 1.0.124 keeps its controls in a closed shadow root, on a <div> it
 * strips of every attribute and appends to <body>, styled from the inside as `display: contents`. While
 * it works it also points the page's icon links at a data: URL. A page cannot read inside a closed root,
 * so both are recognised by what is left to see (read from the extension's published code, 2026-12-28).
 * Another extension built the same way would match too, which is why a finding by shape counts for less.
 */
export const BY_SHAPE = ', by shape: '

function describe(el: EventTarget | null): string {
  if (!(el instanceof Element)) return 'window'
  const id = el.id ? `#${el.id}` : ''
  return `${el.tagName.toLowerCase()}${id}`.slice(0, 60)
}

const MAX_HOLD_ATTEMPTS = 30
const MAX_SLIDE_ATTEMPTS = 20

// The recorder listens on window in the capture phase, before a button can handle its own events.
// Leave the privacy link and optional network check out of input timings, clicks and trust counts.
function isPrivacyControl(e: Event) {
  return e.target instanceof Element && e.target.closest('[data-privacy-control]') !== null
}

/**
 * Records pointer, keyboard, scroll, focus and visibility behavior. Snapshots are cumulative,
 * so the server only needs the latest one.
 *
 * `taskInput` is the box the phrase is typed into: typing is judged from the keys pressed there, so keys
 * pressed anywhere else are marked. `holdMs` is how long the Finish button asks to be held, and `slider`
 * says the page has the slider step; pages without these steps leave them out and record nothing for them.
 */
export function createBehaviorRecorder(opts: {
  footer: Element | null
  taskInput: HTMLInputElement | null
  holdMs?: number
  slider?: boolean
}) {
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
    ...(opts.holdMs ? { hold: { needMs: opts.holdMs, attempts: [], gaveUp: false } } : {}),
    ...(opts.slider ? { slide: { attempts: [], done: false } } : {}),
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
    if (!e.isTrusted && !isPrivacyControl(e)) d.untrusted[e.type] = (d.untrusted[e.type] ?? 0) + 1
  }

  const onMove = (e: MouseEvent) => {
    if (isPrivacyControl(e)) return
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
    if (isPrivacyControl(e)) return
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
    if (isPrivacyControl(e)) return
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
    // Tab can scroll the next field into view even when focus leaves an optional control.
    // Remember the cause of that scroll without adding a key event for the control.
    if (e.type === 'keydown' && e.key === 'Tab' && e.isTrusted) tabAt = now()
    if (isPrivacyControl(e)) return
    const t = now()
    countUntrusted(e)
    const isChar = !!e.key && e.key.length === 1
    // Typing is judged from the phrase alone: a shortcut such as Ctrl+V, a key held on the Finish button
    // and the arrow keys on the slider are not part of it.
    const shortcut = e.ctrlKey || e.metaKey || e.altKey
    const other = shortcut || (!!opts.taskInput && e.target !== opts.taskInput)
    // A physical key has a code. Input injected through the DevTools protocol may carry none, so the
    // character stands in for it: those presses are the ones most worth timing.
    const held = e.code || e.key
    if (e.isTrusted && held && !other) {
      if (e.type === 'keydown') {
        if (!e.repeat && isChar) keysDown.set(held, e.timeStamp)
      } else {
        const down = keysDown.get(held)
        keysDown.delete(held)
        if (down !== undefined && keyHolds.length < MAX_KEYS) keyHolds.push(+(e.timeStamp - down).toFixed(1))
      }
    }
    if (e.type === 'keydown') {
      lastKeydownT = t
      if (['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'End', 'Home', ' '].includes(e.key) && e.target === document.body) d.scroll.keyScrolls++
    }
    if (d.keys.length < MAX_KEYS)
      d.keys.push({ t, type: e.type === 'keydown' ? 'down' : 'up', isTrusted: e.isTrusted, kind: isChar ? 'char' : 'control', ...(other ? { other: true as const } : {}) })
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
    if (isPrivacyControl(e)) return
    // a paste counts for the phrase only when it went into the phrase's box (on a page with no box named, any paste)
    if (!opts.taskInput || e.target === opts.taskInput) d.pastes++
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
  const noteAgentUi = (label: string) => {
    if (!agentUi.includes(label) && agentUi.length < 20) {
      agentUi.push(label)
      dirty = true
    }
  }
  /** elements already looked at, so each is tested once */
  const hostsSeen = new WeakSet<Element>()
  const scanAgentUi = () => {
    agentScanAt = performance.now()
    try {
      for (const el of document.querySelectorAll(agentSelector)) {
        const product = AGENT_UI.find(([, sel]) => el.matches(sel))?.[0] ?? 'agent'
        noteAgentUi(`${product}: ${el.id ? `#${el.id}` : `<${el.tagName.toLowerCase()} class="${String(el.getAttribute('class') ?? '').slice(0, 40)}">`}`)
      }
    } catch {}
    try {
      for (const parent of [document.body, document.documentElement]) {
        for (const el of Array.from(parent?.children ?? [])) {
          // an empty <div> with no attributes that still computes to `display: contents` is styled from
          // inside a shadow root, and a root that `shadowRoot` does not return is a closed one
          if (el.tagName !== 'DIV' || el.attributes.length || el.childNodes.length || el.shadowRoot || hostsSeen.has(el)) continue
          if (getComputedStyle(el).display !== 'contents') continue
          hostsSeen.add(el)
          // confirmed without reading it: an element that already hosts a shadow root refuses a second one
          let closed = false
          try {
            el.attachShadow({ mode: 'open' })
          } catch {
            closed = true
          }
          if (closed) noteAgentUi(`Claude in Chrome${BY_SHAPE}an unnamed <div> under <${parent!.tagName.toLowerCase()}> holding a closed shadow root`)
        }
      }
      for (const link of document.querySelectorAll('head > link[rel~="icon" i]')) {
        if (/^data:/i.test(link.getAttribute('href') ?? '')) noteAgentUi(`Claude in Chrome${BY_SHAPE}the page's icon was pointed at a data: URL`)
      }
    } catch {}
  }
  let mo: MutationObserver | null = null
  if ('MutationObserver' in window) {
    // at most one scan per 250 ms, however busy the page is
    mo = new MutationObserver(() => {
      if (performance.now() - agentScanAt >= 250) scanAgentUi()
    })
    mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] })
  }
  scanAgentUi()

  // Speech voices arrive late and in stages, so they are read at every snapshot, not once at load.
  let synth: SpeechSynthesis | null = null
  try {
    const api = (window as { speechSynthesis?: SpeechSynthesis }).speechSynthesis
    synth = api && typeof api.getVoices === 'function' ? api : null
  } catch {}
  let voicesChangedAt: number | null = null
  /** set while the recorder is stopped and still owes a voices reading: looks at the list again */
  let lateVoices: (() => void) | null = null
  const onVoices = () => {
    voicesChangedAt = now()
    dirty = true
    lateVoices?.()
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

  /** the task is finished: nothing the visitor does is recorded any more */
  let stopped = false
  /** a snapshot has carried a voices reading that can be judged */
  let voicesReported = false
  let lateTimer: ReturnType<typeof setTimeout> | undefined
  const stopWatching = () => {
    io?.disconnect()
    mo?.disconnect()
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
  }
  const stopVoices = () => {
    lateVoices = null
    clearTimeout(voicesTimer)
    clearTimeout(lateTimer)
    synth?.removeEventListener?.('voiceschanged', onVoices)
  }
  /** Once stopped, a snapshot is the record as it stood then, with the voices as they are now. */
  const snapshot = (final = false): BehaviorData => {
    if (!stopped) {
      scanAgentUi()
      d.scroll.docHeight = document.documentElement.scrollHeight
    }
    d.voices = readVoices()
    d.elapsedMs = now()
    d.final = final
    dirty = false
    if (voicesSettled(d)) voicesReported = true
    return JSON.parse(JSON.stringify(d))
  }

  return {
    snapshot,
    /**
     * The task is finished. Recording what the visitor does stops here: whoever uses the page next is not
     * the visitor the run is about. The voices are a reading of the browser, not of the visitor, so when no
     * snapshot has carried a settled list yet, `onLate` gets one more snapshot as soon as the list arrives,
     * or at the settle time if it stays empty. When one already has, nothing is waited for.
     */
    stop(onLate?: (last: BehaviorData) => void) {
      if (stopped) return
      stopped = true
      stopWatching()
      if (voicesReported || !onLate) return stopVoices()
      const send = () => {
        stopVoices()
        onLate(snapshot(true))
      }
      lateVoices = () => {
        if (voicesSettled({ voices: readVoices(), elapsedMs: now() })) send()
      }
      clearTimeout(voicesTimer)
      lateTimer = setTimeout(send, Math.max(0, VOICES_SETTLE_MS - now()) + 100)
      lateVoices()
    },
    isDirty: () => dirty && !stopped,
    markSubmit() {
      if (d.submitAt === null) d.submitAt = now()
    },
    /** One press of the Finish button, reported by the button when the press ends. */
    holdAttempt(a: HoldAttempt) {
      if (d.hold) {
        if (d.hold.attempts.length < MAX_HOLD_ATTEMPTS) d.hold.attempts.push(a)
        else d.hold.attempts[MAX_HOLD_ATTEMPTS - 1] = a
        if (a.full) d.hold.gaveUp = false
      }
      dirty = true
    },
    /** The task is being finished without a full hold. */
    holdGaveUp() {
      if (d.hold) d.hold.gaveUp = true
      dirty = true
    },
    /** One go at the slider, reported by the slider when the handle is let go. */
    slideAttempt(a: SlideAttempt) {
      if (!d.slide) return
      if (d.slide.attempts.length < MAX_SLIDE_ATTEMPTS) d.slide.attempts.push(a)
      // the last slot is kept for the go that gets there, so a long run of failed ones cannot hide it
      else if (a.full) d.slide.attempts[MAX_SLIDE_ATTEMPTS - 1] = a
      if (a.full) d.slide.done = true
      dirty = true
    },
    /** ms since the page started, on the clock every record here uses */
    now,
    onFooterSeen(cb: () => void) {
      footerCb = cb
    },
    dispose() {
      stopWatching()
      stopVoices()
    },
  }
}
