import { createFileRoute } from '@tanstack/react-router'
import { captureRequest, completeRun, isValidToken, readCapped } from '~/server/ingest.server'
import { normalizeTyped } from '~/lib/task-phrase'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })

/** JS-enhanced task submission: checks what was typed and completes the run. The answer says only whether it matched. */
export const Route = createFileRoute('/api/complete/$token')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        if (!isValidToken(params.token)) return json({ ok: false, error: 'unknown_run' }, 404)
        const body = await readCapped(request)
        if (body === null) return json({ ok: false, error: 'too_large' }, 413)
        let parsed: { code?: unknown; behavior?: unknown }
        try {
          parsed = JSON.parse(body)
        } catch {
          return json({ ok: false, error: 'bad_json' }, 400)
        }
        const res = await completeRun(params.token, normalizeTyped(String(parsed.code ?? '')), {
          method: 'js',
          behavior: parsed.behavior ?? null,
          request: captureRequest(request, 'complete'),
        })
        return json(res.ok ? { ok: true } : res)
      },
    },
  },
})
