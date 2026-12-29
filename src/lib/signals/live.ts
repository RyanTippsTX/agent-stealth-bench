/**
 * Live (ephemeral) analysis for the /signals page. Instead of reading stored run_events, it turns
 * what the visitor's own session produced in memory into the same event shapes and runs them
 * through analyzeRun(). That way /signals uses exactly the benchmark's signal registry, context
 * builder and result, and nothing is ever written to the database.
 */
import type { Run, RunEvent } from '../types'
import type { BehaviorData, FingerprintData, ServerRequestData, WebRtcData } from '../probe-types'
import { analyzeRun, computeVerdict, type RunAnalysis } from './index'

export interface LiveObservation {
  /** server capture of the document request for the page */
  page: ServerRequestData | null
  /** whether the page's JavaScript ran (the client sets this on hydration) */
  jsRan: boolean
  /** server capture of the follow-up request the page's JS made, if it arrived */
  beacon: ServerRequestData | null
  /** subresource variants the browser fetched ('img', 'css', 'noscript') */
  pixels: string[]
  fingerprint: FingerprintData | null
  behavior: BehaviorData | null
  /** the page's WebRTC reading, once the probe has finished */
  webrtc?: WebRtcData | null
}

/** Build the run_events a real run would have stored for this observation. */
export function liveEvents(obs: LiveObservation, now = Date.now()): RunEvent[] {
  const at = new Date(now).toISOString()
  const events: RunEvent[] = []
  const push = (kind: string, data: Record<string, any>) =>
    events.push({ id: events.length + 1, run_id: 'live', kind, data, created_at: at })
  if (obs.page) push('server_request', obs.page)
  for (const variant of obs.pixels) push('pixel', { variant })
  if (obs.jsRan) push('js_beacon', obs.beacon ? { _req: obs.beacon } : {})
  if (obs.fingerprint) push('fingerprint', obs.fingerprint)
  if (obs.behavior) push('behavior', obs.behavior)
  // nothing is looked up for the live page, so a differing address is reported without its network's name
  if (obs.webrtc) push('webrtc', obs.webrtc)
  return events
}

/** Analyze a live session with the benchmark's own registry. `startedAt` is when the page was served. */
export function analyzeLive(obs: LiveObservation, startedAt: number, now = Date.now()): RunAnalysis {
  const run: Run = {
    id: 'live',
    user_id: 'live',
    number: 0,
    title: 'Live',
    notes: null,
    prompt: '',
    prompt_template: '',
    token: '',
    task_code: '',
    status: 'started',
    created_at: new Date(startedAt).toISOString(),
    started_at: new Date(startedAt).toISOString(),
    completed_at: null,
    pinned_at: null,
    archived_at: null,
  }
  const a = analyzeRun(run, liveEvents(obs, now), now)
  // A live session never finishes, and the page shows it as live, so its result is worked out as it stands.
  return { ...a, verdict: computeVerdict(a.signals) }
}
