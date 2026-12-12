import { Link, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useEffect, useId, useRef, useState } from 'react'
import { Logo } from './Logo'
import { signOutFn } from '~/server/auth.functions'
import type { SessionUser } from '~/lib/types'

const navLink = 'px-3 py-1.5 rounded-lg text-ink-300 hover:text-ink-100 hover:bg-ink-800'
const menuLink = 'block rounded-lg px-3 py-2.5 text-ink-300 hover:text-ink-100 hover:bg-ink-800'

export function SiteHeader({ user }: { user?: SessionUser | null }) {
  const signOut = useServerFn(signOutFn)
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

  const handleSignOut = async () => {
    setOpen(false)
    try {
      await signOut()
    } finally {
      await router.invalidate()
      router.navigate({ to: '/' })
    }
  }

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
        <nav className="ml-auto hidden items-center gap-1 text-sm sm:flex">
          {/* Plain <a>: /signals scores the page request itself, so it must be a real document navigation, not a client-side fetch. */}
          <a href="/signals" className={onSignals ? `${navLink} text-ink-100` : navLink} aria-current={onSignals ? 'page' : undefined}>
            Signals
          </a>
          {user ? (
            <>
              <Link to="/dashboard" className={navLink} activeProps={{ className: 'text-ink-100' }}>
                Dashboard
              </Link>
              <span className="hidden lg:inline text-ink-500 px-2 max-w-48 truncate">{user.email}</span>
              <button className="btn-ghost py-1.5" onClick={handleSignOut}>
                Sign out
              </button>
            </>
          ) : (
            <Link to="/login" className="btn-primary py-1.5">
              Sign in
            </Link>
          )}
        </nav>

        {/* Phone: menu button */}
        <button
          type="button"
          className="ml-auto inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-ink-600 text-ink-200 hover:bg-ink-800 sm:hidden"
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
        <nav id={menuId} aria-label="Main" className="border-t border-ink-800 bg-ink-950 px-4 pb-4 pt-2 text-sm sm:hidden">
          <a href="/signals" className={onSignals ? `${menuLink} text-ink-100 bg-ink-800` : menuLink} aria-current={onSignals ? 'page' : undefined}>
            Signals
          </a>
          {user ? (
            <>
              <Link to="/dashboard" className={menuLink} activeProps={{ className: 'text-ink-100 bg-ink-800' }}>
                Dashboard
              </Link>
              <div className="mt-2 flex items-center gap-3 border-t border-ink-800 pt-3">
                <span className="min-w-0 flex-1 truncate text-ink-500">{user.email}</span>
                <button className="btn-ghost shrink-0 py-1.5" onClick={handleSignOut}>
                  Sign out
                </button>
              </div>
            </>
          ) : (
            <Link to="/login" className="btn-primary mt-2 w-full py-2">
              Sign in
            </Link>
          )}
        </nav>
      )}
    </header>
  )
}
