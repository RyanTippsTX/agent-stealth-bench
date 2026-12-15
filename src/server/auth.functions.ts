import { createServerFn } from '@tanstack/react-start'
import { redirect } from '@tanstack/react-router'
import { getSupabaseServerClient } from './supabase.server'
import { clearBrowserSecret, linkBrowserToAccount } from './owner.server'
import type { SessionUser } from '~/lib/types'

export const fetchUser = createServerFn({ method: 'GET' }).handler(
  async (): Promise<SessionUser | null> => {
    const supabase = getSupabaseServerClient()
    const { data } = await supabase.auth.getUser()
    if (!data.user) return null
    return { id: data.user.id, email: data.user.email ?? '' }
  },
)

type Creds = { email: string; password: string }
const validateCreds = (d: Creds): Creds => {
  const email = String(d?.email ?? '').trim()
  const password = String(d?.password ?? '')
  if (!email || !email.includes('@') || email.length > 254) throw new Error('Enter a valid email')
  if (password.length < 6 || password.length > 128) throw new Error('Password must be 6–128 characters')
  return { email, password }
}

export type AuthResult =
  | {
      ok: true
      needsConfirmation?: boolean
      /** tests from this browser that now belong to the account */
      moved?: number
      /** this browser had tests but linking them failed; they stay with the browser and linking retries at the next login */
      claimFailed?: boolean
    }
  | { ok: false; message: string }

export const signInFn = createServerFn({ method: 'POST' })
  .validator(validateCreds)
  .handler(async ({ data }): Promise<AuthResult> => {
    const supabase = getSupabaseServerClient()
    const { data: res, error } = await supabase.auth.signInWithPassword(data)
    if (error) {
      const msg = /confirm/i.test(error.message)
        ? 'Your email is not confirmed yet. Click the link in the confirmation email, then sign in.'
        : error.message
      return { ok: false, message: msg }
    }
    const c = await linkBrowserToAccount({ provider: 'supabase', id: res.user.id, email: res.user.email ?? '' })
    return { ok: true, moved: c.moved, claimFailed: c.failed || undefined }
  })

export const signUpFn = createServerFn({ method: 'POST' })
  .validator(validateCreds)
  .handler(async ({ data }): Promise<AuthResult> => {
    const supabase = getSupabaseServerClient()
    const { data: res, error } = await supabase.auth.signUp(data)
    if (error) return { ok: false, message: error.message }
    // With "Confirm email" enabled, signUp returns a user but no session. The browser keeps its
    // tests, and they move over when they sign in after confirming.
    if (!res.session || !res.user) return { ok: true, needsConfirmation: true }
    const c = await linkBrowserToAccount({ provider: 'supabase', id: res.user.id, email: res.user.email ?? '' })
    return { ok: true, moved: c.moved, claimFailed: c.failed || undefined }
  })

/** Ends the session and forgets any browser secret, so the bench in this browser starts empty. */
export const signOutFn = createServerFn({ method: 'POST' }).handler(async () => {
  const supabase = getSupabaseServerClient()
  await supabase.auth.signOut()
  clearBrowserSecret()
  throw redirect({ to: '/' })
})
