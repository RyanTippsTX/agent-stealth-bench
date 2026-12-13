import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import { capturePageRequest, captureRequest } from './ingest.server'
import type { ServerRequestData } from '~/lib/probe-types'

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/**
 * Loader for the public /signals page. Runs on the server for the initial document request, so the
 * capture is the visitor's real navigation request. Nothing is stored: the snapshot (and its IP
 * reputation lookup) is returned to the page and evaluated there.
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
