/**
 * Anonymous identity. A user is a random secret in an httpOnly cookie; the database keeps only its
 * sha256 (users.token_hash). There is no login: the cookie is the user, refreshed on every visit so
 * it is remembered indefinitely. Every run query filters by the user id, so nobody can read or edit
 * someone else's runs (run pages themselves are reached by their unguessable token).
 */
import { createHash, randomBytes } from 'node:crypto'
import { getCookie, setCookie } from '@tanstack/react-start/server'
import { getSql } from './sql.server'

export const USER_COOKIE = 'asb_user'
/** Browsers cap cookie lifetimes at 400 days; refreshing on each visit keeps it indefinitely. */
const COOKIE_MAX_AGE = 60 * 60 * 24 * 400
const SECRET_RE = /^[A-Za-z0-9_-]{43}$/
const hash = (s: string) => createHash('sha256').update(s).digest('hex')

function readSecret(): string | null {
  const v = getCookie(USER_COOKIE)
  return v && SECRET_RE.test(v) ? v : null
}

function writeSecret(secret: string) {
  setCookie(USER_COOKIE, secret, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: COOKIE_MAX_AGE,
  })
}

/** The current user's id, or null for a visitor who hasn't created a run yet. Never creates anything. */
export async function getUserId(): Promise<string | null> {
  const secret = readSecret()
  if (!secret) return null
  const [row] = await getSql()`select id from public.users where token_hash = ${hash(secret)}`
  if (!row) return null
  writeSecret(secret)
  return row.id as string
}

/** Issue a new cookie. Wait for the browser to return it before creating its first run. */
export async function issueUserCookie() {
  const secret = randomBytes(32).toString('base64url')
  await getSql()`insert into public.users (token_hash) values (${hash(secret)})`
  writeSecret(secret)
}
