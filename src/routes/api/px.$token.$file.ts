import { createFileRoute } from '@tanstack/react-router'
import { asVisit, captureRequest, isValidToken, recordEvent } from '~/server/ingest.server'

// 1x1 transparent GIF
const GIF = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), (c) => c.charCodeAt(0))
const VARIANTS = new Set(['img', 'noscript', 'css'])

/** Tracking pixels: /api/px/<token>/img.gif | noscript.gif | css.gif, with ?v=<visit id> saying which page load asked. */
export const Route = createFileRoute('/api/px/$token/$file')({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const variant = params.file.replace(/\.gif$/, '')
        if (isValidToken(params.token) && VARIANTS.has(variant)) {
          const visit = asVisit(new URL(request.url).searchParams.get('v'))
          await recordEvent(params.token, 'pixel', { variant, ...(visit ? { _v: visit } : {}), _req: captureRequest(request, 'pixel', params.token) })
        }
        return new Response(GIF, {
          headers: { 'content-type': 'image/gif', 'cache-control': 'no-store, max-age=0' },
        })
      },
    },
  },
})
