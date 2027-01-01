import type { ServerRequestData } from '../probe-types'
import { readJa4 } from './ja4'
import type { SignalResult } from './types'

/**
 * Vercel can capture a middleware subrequest as the initial document. In the affected
 * visits the JA4 resembled Node.js and navigation headers could have been rewritten.
 * Require both observations on that document. A marker by itself is inconclusive,
 * and a later request has its own connection and different expected headers.
 */
export function middlewareReading(page: ServerRequestData | null, ...headers: string[]): SignalResult | null {
  if (page?.source !== 'page' || !page.headers?.['x-middleware-subrequest']?.trim()) return null
  const connection = readJa4(page.tls?.ja4)
  if (connection?.label !== 'Node.js') return null
  return {
    status: 'na',
    summary: 'The page request has a Vercel middleware marker and a Node.js-like handshake. Its connection and headers may belong to an intermediary.',
    evidence: {
      'x-middleware-subrequest': 'present',
      ja4: connection.ja4.raw,
      ...Object.fromEntries(headers.map((name) => [name, page.headers[name] ?? null])),
    },
  }
}

/** Use a middleware document's address only if later requests corroborate it. */
export function uncertainAddress({ page, requests = [] }: { page: ServerRequestData | null; requests?: ServerRequestData[] }): SignalResult | null {
  const intermediary = middlewareReading(page)
  if (!intermediary) return null
  const later = requests.filter((r) => r?.source !== 'page' && r?.ip)
  if (later.length && later.every((r) => r.ip === page?.ip)) return null
  return {
    ...intermediary,
    summary: intermediary.summary + ' Later requests do not confirm the page address.',
  }
}
