import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export interface RowMenuItem {
  label: string
  onSelect: () => void
  danger?: boolean
  /** data attribute name for tests, e.g. "data-delete-run" */
  data?: string
}

/**
 * A "⋯" button with a small menu. The menu is portaled and position: fixed so neither a scroll box nor
 * the matrix's sticky run column can clip or cover it; it closes on a click elsewhere, Escape or scrolling.
 */
export function RowMenu({ label, items, className = '' }: { label: string; items: RowMenuItem[]; className?: string }) {
  const btnRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ right: number; top: number; bottom: number } | null>(null)
  // opens below the button, or above it when there isn't room below
  const [up, setUp] = useState(false)
  useLayoutEffect(() => {
    if (!at) return
    const h = menuRef.current?.offsetHeight ?? 0
    setUp(at.top + h > window.innerHeight - 8 && at.bottom - h - 8 > 0)
  }, [at])
  useEffect(() => {
    if (!at) return
    const close = (e: Event) => {
      if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return
      if (e.type === 'pointerdown' && (menuRef.current?.contains(e.target as Node) || btnRef.current?.contains(e.target as Node))) return
      setAt(null)
      if (e.type === 'keydown') btnRef.current?.focus()
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    menuRef.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus({ preventScroll: true })
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [at])
  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`-mr-1.5 grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-md text-ink-500 hover:bg-ink-800 hover:text-ink-100 focus-visible:outline-2 focus-visible:outline-signal aria-expanded:bg-ink-800 aria-expanded:text-ink-100 ${className}`}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={!!at}
        data-row-menu
        onClick={() => {
          if (at) return setAt(null)
          const r = btnRef.current?.getBoundingClientRect()
          if (r) setAt({ right: window.innerWidth - r.right, top: r.bottom + 4, bottom: r.top - 4 })
        }}
      >
        <svg viewBox="0 0 16 16" className="h-4 w-4" fill="currentColor" aria-hidden>
          <circle cx="3.5" cy="8" r="1.3" />
          <circle cx="8" cy="8" r="1.3" />
          <circle cx="12.5" cy="8" r="1.3" />
        </svg>
      </button>
      {at &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            className="fixed z-50 min-w-36 rounded-xl border border-ink-700 bg-ink-900 p-1 text-sm shadow-xl shadow-black/50"
            style={up ? { right: at.right, bottom: window.innerHeight - at.bottom } : { right: at.right, top: at.top }}
            data-row-menu-list
          >
            {items.map((it) => (
              <button
                key={it.label}
                type="button"
                role="menuitem"
                className={`flex w-full cursor-pointer items-center rounded-lg px-3 py-1.5 text-left hover:bg-ink-800 focus-visible:bg-ink-800 focus-visible:outline-none ${it.danger ? 'text-red-400' : 'text-ink-100'}`}
                {...(it.data ? { [it.data]: true } : {})}
                onClick={() => {
                  setAt(null)
                  it.onSelect()
                }}
              >
                {it.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  )
}
