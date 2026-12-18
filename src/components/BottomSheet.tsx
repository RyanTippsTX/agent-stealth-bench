import { useEffect, useRef } from 'react'

const OUT_MS = 200

/**
 * A drawer that slides up from the bottom of the screen over the page (a modal <dialog>), so nothing
 * behind it moves. It slides back down when dismissed: swipe its handle down, tap above it, or press
 * Escape; or when the parent sets `open` to false (e.g. after a save). While `busy` (unsaved changes,
 * with their own Save / Cancel) it stays put.
 */
export function BottomSheet({
  open,
  onClose,
  label,
  busy = false,
  children,
}: {
  open: boolean
  onClose: () => void
  label: string
  busy?: boolean
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const closing = useRef(false)
  const drag = useRef<{ y0: number; t0: number; dy: number } | null>(null)

  /** Slide down (from wherever a drag left it), fade the backdrop, then close. */
  const dismiss = () => {
    const d = ref.current
    if (!d?.open || closing.current) return
    closing.current = true
    const from = d.style.transform || 'translateY(0)'
    const done = () => {
      d.style.transform = ''
      closing.current = false
      d.close()
    }
    try {
      d.animate([{ transform: from }, { transform: 'translateY(100%)' }], { duration: OUT_MS, easing: 'ease-in', fill: 'forwards' })
        .finished.then(() => {
          done()
          d.getAnimations().forEach((a) => a.cancel())
        }, done)
      d.animate([{ opacity: 1 }, { opacity: 0 }], { duration: OUT_MS, pseudoElement: '::backdrop', fill: 'forwards' })
    } catch {
      done()
    }
  }

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) dismiss()
    if (!open) return
    // keep the page behind from scrolling while it's open
    const html = document.documentElement
    const prev = html.style.overflow
    html.style.overflow = 'hidden'
    return () => {
      html.style.overflow = prev
    }
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-label={label}
      className="m-0 mt-auto max-h-[85dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-2xl border border-b-0 border-ink-700 bg-ink-900 p-0 text-ink-100 shadow-2xl shadow-black/60 backdrop:bg-black/60 open:animate-sheet-up open:backdrop:animate-fade-in"
      data-sheet
      onClose={onClose}
      onCancel={(e) => {
        // Escape: slide down like any other dismissal (or stay, with unsaved changes)
        e.preventDefault()
        if (!busy) dismiss()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) dismiss()
      }}
    >
      {/* the handle: drag it down to dismiss */}
      <div
        className="flex h-6 cursor-grab touch-none items-center justify-center outline-none active:cursor-grabbing"
        // focusable, and first: it (not a text field) takes focus when the drawer opens, so no keyboard pops up
        tabIndex={-1}
        data-sheet-handle
        onPointerDown={(e) => {
          if (busy) return
          drag.current = { y0: e.clientY, t0: e.timeStamp, dy: 0 }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          const g = drag.current
          const d = ref.current
          if (!g || !d) return
          g.dy = Math.max(0, e.clientY - g.y0)
          d.style.transform = `translateY(${g.dy}px)`
        }}
        onPointerUp={(e) => {
          const g = drag.current
          const d = ref.current
          drag.current = null
          if (!g || !d) return
          const speed = g.dy / Math.max(1, e.timeStamp - g.t0)
          if (g.dy > 80 || (g.dy > 20 && speed > 0.5)) return dismiss()
          // not far or fast enough: spring back
          d.animate([{ transform: `translateY(${g.dy}px)` }, { transform: 'translateY(0)' }], { duration: 150, easing: 'ease-out' })
          d.style.transform = ''
        }}
        onPointerCancel={() => {
          drag.current = null
          if (ref.current) ref.current.style.transform = ''
        }}
      >
        <span className="h-1 w-10 rounded-full bg-ink-600" aria-hidden />
      </div>
      <div className="px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{children}</div>
    </dialog>
  )
}
