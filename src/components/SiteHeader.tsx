import { Link, useRouter } from '@tanstack/react-router'
import { useEffect, useId, useRef, useState } from 'react'
import { Logo } from './Logo'

const navLink = 'px-3 py-1.5 rounded-lg text-ink-300 hover:text-ink-100 hover:bg-ink-800'
const menuLink = 'block rounded-lg px-3 py-2.5 text-ink-300 hover:text-ink-100 hover:bg-ink-800'

export function SiteHeader() {
  const router = useRouter()
  // Each page renders its own header, so reading the current path at render is enough. The cast
  // keeps this file out of the registered route tree's type inference (typing it here is circular).
  const onSignals = (router as unknown as { state: { location: { pathname: string } } }).state.location.pathname === '/signals'
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const headerRef = useRef<HTMLElement>(null)

  // Close the mobile menu on navigation, Escape, or a click outside the header.
  // (router.subscribe rather than useRouterState: the latter here creates a circular Register type inference.)
  useEffect(() => router.subscribe('onResolved', () => setOpen(false)), [router])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    const onPointer = (e: PointerEvent) => {
      if (!headerRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  }, [open])

  return (
    <header ref={headerRef} className="sticky top-0 z-30 border-b border-ink-800 bg-ink-950/80 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4 sm:px-6">
        <Link to="/" className="flex min-w-0 items-center gap-2.5">
          <Logo />
          <span className="truncate font-display font-semibold tracking-tight">
            agent<span className="text-signal">·</span>stealth<span className="text-signal">·</span>bench
          </span>
        </Link>

        {/* Desktop / tablet nav */}
        <nav className="ml-auto hidden items-center gap-1 text-sm md:flex">
          <Link to="/benchmarks" className={navLink} activeProps={{ className: 'text-signal' }}>Benchmarks</Link>
          {/* Plain <a>: /signals scores the page request itself, so it must be a real document navigation, not a client-side fetch. */}
          <a href="/signals" className={onSignals ? `${navLink} text-ink-100` : navLink} aria-current={onSignals ? 'page' : undefined}>
            Signals
          </a>
          <Link to="/methodology" className={navLink} activeProps={{ className: 'text-signal' }}>Methodology</Link>
          <Link to="/privacy" className={navLink} activeProps={{ className: 'text-signal' }}>Privacy</Link>
          <Link to="/dashboard" data-nav-dashboard className={`${navLink} ml-2 border border-ink-600`} activeProps={{ className: 'text-ink-100' }}>
            Dashboard
          </Link>
        </nav>

        {/* Phone: menu button */}
        <button
          type="button"
          className="ml-auto inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-ink-600 text-ink-200 hover:bg-ink-800 md:hidden"
          aria-expanded={open}
          aria-controls={menuId}
          aria-label={open ? 'Close menu' : 'Open menu'}
          onClick={() => setOpen((o) => !o)}
        >
          <svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden>
            {open ? <path d="M5 5l10 10M15 5L5 15" /> : <path d="M3.5 6h13M3.5 10h13M3.5 14h13" />}
          </svg>
        </button>
      </div>

      {open && (
        // Overlays the page (absolute, under the menu button) instead of pushing the layout down.
        <nav
          id={menuId}
          aria-label="Main"
          className="absolute right-4 top-full mt-2 w-max rounded-xl border border-ink-700 bg-ink-900 p-1.5 text-sm shadow-xl shadow-black/40 md:hidden"
        >
          <Link to="/benchmarks" className={menuLink} activeProps={{ className: 'text-signal bg-ink-800' }}>Benchmarks</Link>
          <a href="/signals" className={onSignals ? `${menuLink} text-ink-100 bg-ink-800` : menuLink} aria-current={onSignals ? 'page' : undefined}>
            Signals
          </a>
          <Link to="/fingerprint" className={menuLink} activeProps={{ className: 'text-ink-100 bg-ink-800' }}>
            Fingerprint
          </Link>
          <Link to="/methodology" className={menuLink} activeProps={{ className: 'text-signal bg-ink-800' }}>Methodology</Link>
          <Link to="/privacy" className={menuLink} activeProps={{ className: 'text-signal bg-ink-800' }}>Privacy</Link>
          <Link to="/dashboard" className={menuLink} activeProps={{ className: 'text-ink-100 bg-ink-800' }}>
            Dashboard
          </Link>
        </nav>
      )}
    </header>
  )
}

export function SiteFooter() {
  return (
    <footer className="mt-10 border-t border-ink-700 text-sm text-ink-300">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-5 px-4 py-8 sm:px-6">
        <span className="inline-flex items-center gap-2 font-display font-semibold text-ink-200"><Logo className="size-6" />Agent Stealth Bench</span>
        <nav className="flex flex-wrap gap-x-6 gap-y-3 [&_a:hover]:text-signal" aria-label="Resources">
          <Link to="/benchmarks">Benchmarks</Link>
          <Link to="/fingerprint">Fingerprint experiment</Link>
          <Link to="/methodology">Methodology</Link>
          <Link to="/privacy">Privacy</Link>
          <a href="https://github.com/RyanTippsTX/agent-stealth-bench" rel="noreferrer" target="_blank">GitHub ↗</a>
        </nav>
      </div>
    </footer>
  )
}
