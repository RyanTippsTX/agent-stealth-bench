import { createFileRoute } from '@tanstack/react-router'

// 1x1 transparent GIF
const GIF = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), (c) => c.charCodeAt(0))

/**
 * Subresource pixels for /demo: /api/demo-px/img.gif | css.gif | noscript.gif. Unlike the run
 * pixels nothing is recorded; the page checks its own resource timing to see which ones loaded.
 */
export const Route = createFileRoute('/api/demo-px/$file')({
  server: {
    handlers: {
      GET: async () =>
        new Response(GIF, {
          headers: { 'content-type': 'image/gif', 'cache-control': 'no-store, max-age=0', 'x-robots-tag': 'noindex' },
        }),
    },
  },
})
