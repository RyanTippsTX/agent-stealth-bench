import type { BehaviorData, ClickRecord } from '~/lib/probe-types'

const MAX_POINTS = 600
const MAX_KEYS = 300
const MAX_INPUTS = 200
const MAX_CLICKS = 50
const MAX_SCROLL_SAMPLES = 200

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
  }
  let dirty = false
  let lastPointT = -1
  let lastKeydownT = -1e9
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
  }
  const onClick = (e: MouseEvent) => {
    const t = now()
    countUntrusted(e)
    let dx: number | null = null, dy: number | null = null, w: number | null = null, h: number | null = null
    const target = e.target instanceof Element ? e.target.closest('button, input, a, label') ?? e.target : null
    if (target) {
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
    }
    if (d.clicks.length < MAX_CLICKS) d.clicks.push(rec)
    touch()
  }
  const onKey = (e: KeyboardEvent) => {
    const t = now()
    countUntrusted(e)
    if (e.type === 'keydown') {
      lastKeydownT = t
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

  const opt = { capture: true, passive: true } as const
  window.addEventListener('mousemove', onMove, opt)
  window.addEventListener('pointerdown', onPointerDown, opt)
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
      window.removeEventListener('mousemove', onMove, opt)
      window.removeEventListener('pointerdown', onPointerDown, opt)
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
