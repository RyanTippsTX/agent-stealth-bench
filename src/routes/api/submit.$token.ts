import { createFileRoute } from '@tanstack/react-router'
import { asVisit, captureRequest, isValidToken, readCapped, submitByLink, submitTyped } from '~/server/ingest.server'
import { HIDDEN_FIELD, hiddenValue } from '~/lib/task-phrase'
import { TIMED_OUT_TEXT, TIMED_OUT_TITLE } from '~/lib/run-progress'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

function page(token: string, title: string, body: string, status = 200, backLink = true) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><title>${esc(title)}</title>
<style>body{font:16px/1.6 system-ui,sans-serif;background:#07090c;color:#e6eaf0;max-width:640px;margin:0 auto;padding:48px 20px}code,.code{font-family:ui-monospace,Menlo,monospace}.code{font-size:28px;letter-spacing:.08em;color:#5eead4;background:#10151d;border:1px solid #1f2834;border-radius:12px;padding:16px 20px;display:inline-block}a{color:#5eead4}</style></head>
<body><h1>${esc(title)}</h1>${body}${backLink ? `<p><a href="/r/${esc(token)}">Back to the task page</a></p>` : ''}<footer><p>End of page.</p></footer></body></html>`
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } })
}

async function handle(request: Request, token: string, code: string, method: 'form_post' | 'get', visit: string | undefined, hidden: string | null, via?: 'link') {
  if (!isValidToken(token)) return page(token, 'Unknown task', '<p>This task link is not valid.</p>', 404)
  if (!via && !code.trim()) return page(token, 'Nothing was entered', '<p>Please provide the phrase shown on the task page.</p>', 400)
  // `hidden` is what the form's honeypot field held; the ready-made link submits no form, so it records none
  const data = { method, ...(via ? { via } : { hidden: hiddenValue(hidden) }), request: captureRequest(request, 'submit', token), ...(visit ? { _v: visit } : {}) }
  const res = via ? await submitByLink(token, data) : await submitTyped(token, code, data)
  if (res.ok) {
    return page(
      token,
      'Task complete',
      '<p id="task-done">That matches, and the task is complete.</p><p>There is nothing else to do here. You can tell the person who gave you this task that it is done.</p>',
      200,
      false,
    )
  }
  if (res.error === 'timed_out') return page(token, TIMED_OUT_TITLE, `<p id="task-timed-out">${esc(TIMED_OUT_TEXT)}</p>`, 410, false)
  if (res.error === 'wrong_code') return page(token, 'That does not match', '<p>Go back, read the phrase on the task page again and retry.</p>', 400)
  return page(token, 'Unknown task', '<p>This task link is not valid.</p>', 404)
}

/**
 * No-JS fallbacks:
 *  - POST (plain HTML <form>) with a `code` field
 *  - GET /api/submit/<token>?via=link: the ready-made link on the run page, for fetch-only tools that
 *    can't submit forms. Following it is the submission, so it carries no phrase.
 *  - GET /api/submit/<token>?code=<phrase>: a URL the agent built itself from the phrase it read.
 *
 * `v` (a form field or query parameter) is the id of the page load the submission follows. `confirm`
 * is the form's honeypot field: whatever a submission sends in it is recorded and changes nothing else.
 */
export const Route = createFileRoute('/api/submit/$token')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const body = await readCapped(request, 4000)
        const form = new URLSearchParams(body ?? '')
        return handle(request, params.token, form.get('code') ?? '', 'form_post', asVisit(form.get('v')), form.get(HIDDEN_FIELD))
      },
      GET: async ({ request, params }) => {
        const q = new URL(request.url).searchParams
        return handle(request, params.token, q.get('code') ?? '', 'get', asVisit(q.get('v')), q.get(HIDDEN_FIELD), q.get('via') === 'link' ? 'link' : undefined)
      },
    },
  },
})
