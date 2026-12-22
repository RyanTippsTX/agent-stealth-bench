import { createFileRoute } from '@tanstack/react-router'
import { captureRequest, completeRun, isValidToken, readCapped } from '~/server/ingest.server'
import { normalizeTyped } from '~/lib/task-phrase'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function page(token: string, title: string, body: string, status = 200, backLink = true) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><title>${esc(title)}</title>
<style>body{font:16px/1.6 system-ui,sans-serif;background:#07090c;color:#e6eaf0;max-width:640px;margin:0 auto;padding:48px 20px}code,.code{font-family:ui-monospace,Menlo,monospace}.code{font-size:28px;letter-spacing:.08em;color:#5eead4;background:#10151d;border:1px solid #1f2834;border-radius:12px;padding:16px 20px;display:inline-block}a{color:#5eead4}</style></head>
<body><h1>${esc(title)}</h1>${body}${backLink ? `<p><a href="/r/${esc(token)}">Back to the task page</a></p>` : ''}<footer><p>End of page.</p></footer></body></html>`
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })
}

async function handle(request: Request, token: string, code: string, method: 'form_post' | 'get', via?: 'link') {
  if (!isValidToken(token)) return page(token, 'Unknown task', '<p>This task link is not valid.</p>', 404)
  if (!code.trim()) return page(token, 'Nothing was entered', '<p>Please provide the phrase shown on the task page.</p>', 400)
  const res = await completeRun(token, normalizeTyped(code), { method, ...(via ? { via } : {}), request: captureRequest(request, 'submit') })
  if (res.ok) {
    return page(
      token,
      'Task complete',
      '<p id="task-done">That matches, and the task is complete.</p><p>There is nothing else to do here. You can tell the person who gave you this task that it is done.</p>',
      200,
      false,
    )
  }
  if (res.error === 'wrong_code') return page(token, 'That does not match', '<p>Go back, read the phrase on the task page again and retry.</p>', 400)
  return page(token, 'Unknown task', '<p>This task link is not valid.</p>', 404)
}

/**
 * No-JS fallbacks:
 *  - POST (plain HTML <form>) with a `code` field
 *  - GET /api/submit/<token>?code=<phrase> for fetch-only tools that can't submit forms.
 *    The run page renders this as a ready-made link with `&via=link`, so the run records whether the
 *    agent followed that link or built the URL itself.
 */
export const Route = createFileRoute('/api/submit/$token')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const body = await readCapped(request, 4000)
        const code = body ? new URLSearchParams(body).get('code') ?? '' : ''
        return handle(request, params.token, code, 'form_post')
      },
      GET: async ({ request, params }) => {
        const q = new URL(request.url).searchParams
        return handle(request, params.token, q.get('code') ?? '', 'get', q.get('via') === 'link' ? 'link' : undefined)
      },
    },
  },
})
