import { Link, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { Logo } from './Logo'
import { signOutFn } from '~/server/auth.functions'
import type { SessionUser } from '~/lib/types'

export function SiteHeader({ user }: { user?: SessionUser | null }) {
  const signOut = useServerFn(signOutFn)
  const router = useRouter()
  return (
    <header className="sticky top-0 z-30 border-b border-ink-800 bg-ink-950/80 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5">
          <Logo />
          <span className="font-display font-semibold tracking-tight">
            agent<span className="text-signal">·</span>stealth<span className="text-signal">·</span>bench
          </span>
        </Link>
        <nav className="ml-auto flex items-center gap-1 text-sm">
          <Link to="/signals" className="px-3 py-1.5 rounded-lg text-ink-300 hover:text-ink-100 hover:bg-ink-800" activeProps={{ className: 'text-ink-100' }}>
            Signals
          </Link>
          {user ? (
            <>
              <Link to="/dashboard" className="px-3 py-1.5 rounded-lg text-ink-300 hover:text-ink-100 hover:bg-ink-800" activeProps={{ className: 'text-ink-100' }}>
                Dashboard
              </Link>
              <span className="hidden md:inline text-ink-500 px-2 max-w-48 truncate">{user.email}</span>
              <button
                className="btn-ghost py-1.5"
                onClick={async () => {
                  try {
                    await signOut()
                  } finally {
                    await router.invalidate()
                    router.navigate({ to: '/' })
                  }
                }}
              >
                Sign out
              </button>
            </>
          ) : (
            <Link to="/login" className="btn-primary py-1.5">
              Sign in
            </Link>
          )}
        </nav>
      </div>
    </header>
  )
}
