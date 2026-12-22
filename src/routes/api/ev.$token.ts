import { createFileRoute } from '@tanstack/react-router'
import {
  CLIENT_EVENT_KINDS,
  asVisit,
  captureRequest,
  finishWebRtcReading,
  isValidToken,
  readCapped,
  recordEvent,
} from '~/server/ingest.server'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })

/** Client-side probe events (JSON or text/plain from navigator.sendBeacon). */
export const Route = createFileRoute('/api/ev/$token')({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        if (!isValidToken(params.token)) return json({ ok: false }, 404)
        const body = await readCapped(request)
        if (body === null) return json({ ok: false, error: 'too_large' }, 413)
        let parsed: { kind?: unknown; data?: unknown; v?: unknown }
        try {
          parsed = JSON.parse(body)
        } catch {
          return json({ ok: false, error: 'bad_json' }, 400)
        }
        const kind = String(parsed.kind ?? '')
        if (!CLIENT_EVENT_KINDS.has(kind)) return json({ ok: false, error: 'bad_kind' }, 400)
        const data = (parsed.data && typeof parsed.data === 'object' ? parsed.data : {}) as Record<string, unknown>
        // which page load sent it
        const visit = asVisit(parsed.v)
        if (visit) data._v = visit
        else delete data._v
        if (kind === 'js_beacon') data._req = captureRequest(request, 'event', params.token)
        if (kind === 'webrtc') await finishWebRtcReading(request, params.token, data)
        const ok = await recordEvent(params.token, kind, data)
        return json({ ok }, ok ? 200 : 404)
      },
    },
  },
})
