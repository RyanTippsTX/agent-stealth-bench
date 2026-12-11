import { getRequest } from '@tanstack/react-start/server'

/** Public origin of the current request (works behind Vercel's proxy and locally). */
export function getRequestOrigin(): string {
  const req = getRequest()
  const h = req.headers
  const host = h.get('x-forwarded-host') || h.get('host')
  const proto = (h.get('x-forwarded-proto') || '').split(',')[0].trim()
  if (host) {
    const isLocal = /^(localhost|127\.|\[::1\])/.test(host)
    return `${proto || (isLocal ? 'http' : 'https')}://${host}`
  }
  return new URL(req.url).origin
}
