import { createFileRoute, redirect, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useState } from 'react'
import { signInFn, signUpFn } from '~/server/auth.functions'
import { SiteHeader } from '~/components/SiteHeader'

export const Route = createFileRoute('/login')({
  beforeLoad: ({ context }) => {
    if (context.user) throw redirect({ to: '/dashboard' })
  },
  head: () => ({ meta: [{ title: 'Sign in — Agent Stealth Bench' }] }),
  component: LoginPage,
})

function LoginPage() {
  const router = useRouter()
  const signIn = useServerFn(signInFn)
  const signUp = useServerFn(signUpFn)
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'error' | 'info'; text: string } | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setMsg(null)
    try {
      const fn = mode === 'signin' ? signIn : signUp
      const res = await fn({ data: { email, password } })
      if (!res.ok) {
        setMsg({ tone: 'error', text: res.message })
      } else if ('needsConfirmation' in res && res.needsConfirmation) {
        setMsg({ tone: 'info', text: 'Account created. Check your email for a confirmation link, then come back and sign in.' })
        setMode('signin')
      } else {
        await router.invalidate()
        await router.navigate({
          to: '/dashboard',
          search: res.claimFailed ? { claim: 'failed' } : res.moved ? { moved: res.moved } : {},
        })
      }
    } catch (err) {
      setMsg({ tone: 'error', text: err instanceof Error ? err.message : 'Something went wrong' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-screen grid-bg">
      <SiteHeader />
      <div className="mx-auto max-w-md px-4 py-16">
        <div className="card p-7 bg-ink-900">
          <div className="flex rounded-lg bg-ink-950 p-1 text-sm">
            {(['signin', 'signup'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMode(m)
                  setMsg(null)
                }}
                className={`flex-1 rounded-md py-2 font-medium transition-colors ${mode === m ? 'bg-ink-800 text-ink-100' : 'text-ink-400 hover:text-ink-200'}`}
              >
                {m === 'signin' ? 'Sign in' : 'Create account'}
              </button>
            ))}
          </div>
          <h1 className="font-display text-2xl font-semibold mt-6">{mode === 'signin' ? 'Welcome back' : 'Start benchmarking'}</h1>
          <p className="text-sm text-ink-400 mt-1">
            {mode === 'signin' ? 'Optional. Tests you ran in this browser move to your account.' : 'Free. Email + password, no magic links.'}
          </p>

          <form onSubmit={submit} className="mt-6 space-y-4">
            <div>
              <label className="label" htmlFor="email">Email</label>
              <input id="email" type="email" required autoComplete="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div>
              <label className="label" htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                required
                minLength={6}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                className="input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {msg && (
              <p className={`text-sm rounded-lg px-3 py-2 ${msg.tone === 'error' ? 'bg-fail/10 text-fail' : 'bg-info/10 text-info'}`} role="status">
                {msg.text}
              </p>
            )}
            <button type="submit" disabled={busy} className="btn-primary w-full py-2.5">
              {busy ? 'Working…' : mode === 'signin' ? 'Sign in' : 'Create account'}
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
