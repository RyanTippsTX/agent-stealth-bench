/**
 * Owners: whose tests these are. An owner is the app's own record, independent of any login.
 * A request proves it is an owner with a credential (owner_credentials):
 * - browser: a random secret in an httpOnly cookie (the default; no login needed)
 * - device:  reserved for a later device-ID option
 * - auth:    "<provider>:<user id>" for a logged-in account
 *
 * A logged-in request acts as its account's owner. Logging in links the browser's owner to the
 * account, or merges it into the account's existing owner, then forgets the browser secret.
 */
import { createHash, randomBytes } from 'node:crypto'
import { deleteCookie, getCookie, setCookie } from '@tanstack/react-start/server'
import { getSql } from './sql.server'
import { authKey, getAuthUser, type AuthUser } from './identity.server'

export const OWNER_COOKIE = 'asb_owner'
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365
const hash = (s: string) => createHash('sha256').update(s).digest('hex')

export interface Viewer {
  /** null until this visitor creates their first test */
  ownerId: string | null
  account: AuthUser | null
}

function readBrowserSecret(): string | null {
  const v = getCookie(OWNER_COOKIE)
  return v && /^[A-Za-z0-9_-]{43}$/.test(v) ? v : null
}

export function clearBrowserSecret() {
  deleteCookie(OWNER_COOKIE, { path: '/' })
}

async function findOwner(kind: 'browser' | 'auth', key: string): Promise<string | null> {
  const [row] = await getSql()`select owner_id from public.owner_credentials where kind = ${kind} and key = ${key}`
  return (row?.owner_id as string | undefined) ?? null
}

/** The current visitor and their owner, if they have one. Never creates anything. */
export async function getViewer(): Promise<Viewer> {
  const account = await getAuthUser()
  if (account) return { account, ownerId: await findOwner('auth', authKey(account)) }
  const secret = readBrowserSecret()
  return { account: null, ownerId: secret ? await findOwner('browser', hash(secret)) : null }
}

/** The owner to create a test for: the current one, or a new one (with a browser secret when not logged in). */
export async function ensureOwner(): Promise<Viewer & { ownerId: string }> {
  const v = await getViewer()
  if (v.ownerId) return v as Viewer & { ownerId: string }
  const sql = getSql()
  if (v.account) {
    const key = authKey(v.account)
    const ownerId = await sql.begin(async (tx) => {
      const [o] = await tx`insert into public.owners default values returning id`
      await tx`insert into public.owner_credentials (owner_id, kind, key) values (${o.id}, 'auth', ${key}) on conflict (kind, key) do nothing`
      const [c] = await tx`select owner_id from public.owner_credentials where kind = 'auth' and key = ${key}`
      // a parallel request linked the account first: use that owner, drop ours
      if (c.owner_id !== o.id) await tx`delete from public.owners where id = ${o.id}`
      return c.owner_id as string
    })
    return { ...v, ownerId }
  }
  const secret = randomBytes(32).toString('base64url')
  const ownerId = await sql.begin(async (tx) => {
    const [o] = await tx`insert into public.owners default values returning id`
    await tx`insert into public.owner_credentials (owner_id, kind, key) values (${o.id}, 'browser', ${hash(secret)})`
    return o.id as string
  })
  setCookie(OWNER_COOKIE, secret, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: COOKIE_MAX_AGE,
  })
  return { ...v, ownerId }
}

/**
 * Right after login: give the account this browser's tests. If the account has no owner yet, the
 * browser's owner becomes the account's; otherwise the browser's tests merge into the account's
 * owner. Either way the browser secret is forgotten. Returns how many tests now belong to the account
 * because of this browser.
 */
export async function linkBrowserToAccount(account: AuthUser): Promise<{ moved: number; failed: boolean }> {
  const secret = readBrowserSecret()
  if (!secret) return { moved: 0, failed: false }
  const browserKey = hash(secret)
  const accountKey = authKey(account)
  try {
    const moved = await getSql().begin(async (tx) => {
      const [b] = await tx`select owner_id from public.owner_credentials where kind = 'browser' and key = ${browserKey}`
      if (!b) return 0
      const from = b.owner_id as string
      const [{ n }] = await tx`select count(*)::int as n from public.subjects where owner_id = ${from}`
      const [a] = await tx`select owner_id from public.owner_credentials where kind = 'auth' and key = ${accountKey}`
      if (!a) {
        await tx`insert into public.owner_credentials (owner_id, kind, key) values (${from}, 'auth', ${accountKey})`
      } else if (a.owner_id !== from) {
        const to = a.owner_id as string
        await tx`update public.subjects set owner_id = ${to} where owner_id = ${from}`
        // keep any other ways in (a future device id) pointing at the merged owner
        await tx`update public.owner_credentials set owner_id = ${to} where owner_id = ${from} and kind not in ('browser', 'auth')`
        await tx`delete from public.owners where id = ${from}`
      }
      await tx`delete from public.owner_credentials where kind = 'browser' and key = ${browserKey}`
      return n as number
    })
    clearBrowserSecret()
    return { moved, failed: false }
  } catch (e) {
    console.error('[owners] linking browser tests to the account failed:', e instanceof Error ? e.message : e)
    return { moved: 0, failed: true }
  }
}
