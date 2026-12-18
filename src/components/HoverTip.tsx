import { useEffect, useLayoutEffect, useRef, useState } from 'react'

/**
 * Wraps its children and shows `tip` at once on hover (no native title delay). The bubble is
 * position: fixed and rendered in place rather than portaled, so it also works inside a modal <dialog>
 * (the top layer would cover a portal to <body>) while still escaping scroll boxes. Scrolling hides it.
 */
export function HoverTip({ tip, children, className = '' }: { tip: React.ReactNode; children: React.ReactNode; className?: string }) {
  const anchor = useRef<HTMLSpanElement>(null)
  const bubble = useRef<HTMLSpanElement>(null)
  const [shown, setShown] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    if (!shown) return setPos(null)
    const a = anchor.current?.getBoundingClientRect()
    const b = bubble.current?.getBoundingClientRect()
    if (!a || !b) return
    const left = Math.min(Math.max(8, a.left + a.width / 2 - b.width / 2), window.innerWidth - b.width - 8)
    const below = a.bottom + 6
    setPos({ left, top: below + b.height > window.innerHeight - 8 ? a.top - 6 - b.height : below })
  }, [shown])
  useEffect(() => {
    if (!shown) return
    const hide = () => setShown(false)
    window.addEventListener('scroll', hide, true)
    return () => window.removeEventListener('scroll', hide, true)
  }, [shown])
  return (
    <span ref={anchor} className={className} onMouseEnter={() => setShown(true)} onMouseLeave={() => setShown(false)}>
      {children}
      {shown && (
        <span
          ref={bubble}
          role="tooltip"
          className="pointer-events-none fixed z-50 block w-max max-w-64 rounded-lg border border-ink-700 bg-ink-850 px-3 py-2 text-left font-sans text-xs font-normal leading-relaxed text-ink-200 shadow-xl shadow-black/40"
          style={pos ?? { left: 0, top: 0, visibility: 'hidden' }}
          data-hover-tip
        >
          {tip}
        </span>
      )}
    </span>
  )
}
