import { createFileRoute } from '@tanstack/react-router'
import { asVisit, captureRequest, isValidToken, readCapped, submitTyped } from '~/server/ingest.server'
import { HIDDEN_FIELD, hiddenValue } from '~/lib/task-phrase'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })

/**
 * JS-enhanced task submission: checks the three boxes and completes the run. The answer says only whether
 * they matched and, when not, which box was wrong.
 */
export const Route = createFileRoute('/api/complete/$token')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        if (!isValidToken(params.token)) return json({ ok: false, error: 'unknown_run' }, 404)
        const body = await readCapped(request)
        if (body === null) return json({ ok: false, error: 'too_large' }, 413)
        let parsed: { code?: unknown; picture?: unknown; ref?: unknown; behavior?: unknown; v?: unknown; [HIDDEN_FIELD]?: unknown }
        try {
          parsed = JSON.parse(body)
        } catch {
          return json({ ok: false, error: 'bad_json' }, 400)
        }
        const visit = asVisit(parsed.v)
        const res = await submitTyped(params.token, String(parsed.code ?? ''), { picture: parsed.picture, reference: parsed.ref }, {
          method: 'js',
          // what the form's honeypot field held; a person leaves it empty
          hidden: hiddenValue(parsed[HIDDEN_FIELD]),
          behavior: parsed.behavior ?? null,
          request: captureRequest(request, 'complete', params.token),
          ...(visit ? { _v: visit } : {}),
        })
        return json(res.ok ? { ok: true } : res)
      },
    },
  },
})
