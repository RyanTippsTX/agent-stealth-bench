/**
 * Quick height + fade animation for expanding/collapsing a row's details, so opening one doesn't make
 * the rest of the page jump. Not decorative: short enough to never feel like waiting.
 * Skipped entirely for people who ask for reduced motion.
 */
const OPEN_MS = 180
const CLOSE_MS = 140

const running = new WeakMap<HTMLElement, Animation>()

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Animate `el` to its natural height (open) or to 0 (close). It starts from its current height (so an
 * interrupted animation reverses smoothly) unless `from` is given: 0 for something that was just revealed.
 */
export function animateExpand(el: HTMLElement, opening: boolean, onDone?: () => void, from?: number) {
  if (reducedMotion()) {
    onDone?.()
    return
  }
  const start = from ?? el.getBoundingClientRect().height
  running.get(el)?.cancel()
  const to = opening ? el.scrollHeight : 0
  el.style.overflow = 'hidden'
  const anim = el.animate(
    [
      { height: `${start}px`, opacity: opening ? Math.min(start / (to || 1), 1) : 1 },
      { height: `${to}px`, opacity: opening ? 1 : 0 },
    ],
    // a closed one holds at 0 until the content is actually hidden/unmounted (no one-frame flash back to
    // full height); the next animateExpand cancels it
    { duration: opening ? OPEN_MS : CLOSE_MS, easing: 'cubic-bezier(0.2, 0, 0, 1)', fill: opening ? 'none' : 'forwards' },
  )
  running.set(el, anim)
  anim.onfinish = () => {
    if (opening) {
      running.delete(el)
      el.style.overflow = ''
    }
    onDone?.()
  }
  anim.oncancel = () => {
    if (running.get(el) === anim) running.delete(el)
  }
}

/**
 * onClick for a <summary> whose <details> wraps its content in one `[data-expand]` element:
 * animates the toggle instead of letting the browser snap it open or shut.
 */
export function onSummaryClick(e: React.MouseEvent<HTMLElement>) {
  const details = e.currentTarget.closest('details')
  const body = details?.querySelector<HTMLElement>(':scope > [data-expand]')
  if (!details || !body || reducedMotion()) return
  e.preventDefault()
  const closing = body.dataset.closing === '1'
  if (details.open && !closing) {
    body.dataset.closing = '1'
    animateExpand(body, false, () => {
      delete body.dataset.closing
      details.open = false
    })
  } else {
    delete body.dataset.closing
    const wasOpen = details.open
    details.open = true
    animateExpand(body, true, undefined, wasOpen ? undefined : 0)
  }
}
