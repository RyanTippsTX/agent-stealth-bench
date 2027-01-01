import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { capturePageRequest, captureRequest } from './ingest.server'
import type { ServerRequestData } from '~/lib/probe-types'
import type { ServerSeen } from '~/lib/device-id'

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/**
 * Loader for the public /signals page. Runs on the server for the initial document request, so the
 * capture is the visitor's navigation request. The demo creates no run. The server can cache
 * IP lookup results and vendor address lists. The browser evaluates the returned snapshot.
 */
export const loadDemoPage = createServerFn({ method: 'GET' }).handler(async () => {
  setResponseHeader('cache-control', 'no-store, max-age=0')
  setResponseHeader('x-robots-tag', 'noindex')
  const page: ServerRequestData = await capturePageRequest()
  const code = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('')
  return { page, code, servedAt: Date.now() }
})

/**
 * The demo's "JS beacon": the page calls this once JavaScript runs, and gets back what the server
 * saw for that second request (so the IP / User-Agent consistency check has two requests to compare).
 * No database write.
 */
export const demoBeacon = createServerFn({ method: 'POST' }).handler(async (): Promise<ServerRequestData> => {
  setResponseHeader('cache-control', 'no-store')
  return captureRequest(getRequest(), 'event')
})

/**
 * The /fingerprint demo uses request address, network and TLS metadata. It shares the server's
 * IP lookup cache with /signals and the task page. Comparison fragments stay in the browser.
 */
export const loadFingerprintPage = createServerFn({ method: 'GET' }).handler(async (): Promise<ServerSeen> => {
  setResponseHeader('cache-control', 'no-store, max-age=0')
  setResponseHeader('x-robots-tag', 'noindex')
  const page = await capturePageRequest()
  const intel = page.ipIntel?.ok ? page.ipIntel : null
  const edgeAsn = Number(page.headers['x-vercel-ip-as-number'])
  return {
    ip: page.ip,
    asn: intel?.asn ?? (edgeAsn > 0 ? edgeAsn : undefined),
    org: intel?.company || intel?.asnOrg || undefined,
    city: intel?.city ?? page.geo.city,
    country: intel?.countryCode ?? intel?.country ?? page.geo.country,
    ja4: page.tls.ja4 ?? null,
  }
})
