import type { Run, RunEvent } from '../types'
import { voicesSettled, type BehaviorData, type FingerprintData, type ServerRequestData, type WebRtcEvent } from '../probe-types'
import type { SignalContext, VisitSummary } from './types'
import { computeProgress } from '../run-progress'
import { middlewareReading, uncertainAddress } from './middleware-reading'

/** One load of the task page and everything that page sent. */
interface Visit {
  id: string | null
  at: string
  page: ServerRequestData | null
  requests: ServerRequestData[]
  pixels: SignalContext['pixels']
  jsBeacon: Record<string, any> | null
  fingerprint: FingerprintData | null
  behavior: BehaviorData | null
  webrtc: WebRtcEvent | null
  /** A JS finish says whether to expect an optional reading. Older pages always asked. */
  webrtcRequested?: boolean
  completion: SignalContext['completion']
  /** the request that finished the task carried the page's snapshot, which is then the record of the visit */
  sealed: boolean
  /** the readings the page reported it could not take (`where` of its client_error events) */
  failed: string[]
  /** the page sent the snapshot it marks as its last, as it unloaded */
  unloaded: boolean
  wrongTyped: string[]
  wrongHidden: string[]
}

/**
 * A finished run's record closes this long after the request that finished it: nothing that arrives
 * later is read, so a result that has been shown never changes. It is long enough for what a page sends
 * around the finish: its last snapshot as it unloads, when it was not the page that did the submitting,
 * and the readings a browser gives late (the voices take up to four seconds from the page load). Both
 * times are the server's, so the visitor's clock plays no part.
 */
export const RECORD_CLOSES_MS = 5000

/**
 * A snapshot the page sent by itself. Snapshots are cumulative, so the latest is the most complete.
 *
 * What the visitor did is read up to the finish and no further: whoever uses the page afterwards is not
 * the visitor the run is about. A finish through the page's button carries the snapshot, and a later one
 * supplies only the voices, when the browser had not listed them in time: they describe the browser, and
 * nothing done on the page changes them. Any other finish carries none, so the page's last one is taken
 * whole while the record is open.
 */
function addSnapshot(v: Visit, b: BehaviorData) {
  if (!v.sealed) {
    if (!v.behavior || (b.elapsedMs ?? 0) >= v.behavior.elapsedMs) v.behavior = b
    return
  }
  if (!v.behavior || b.voices === undefined || voicesSettled(v.behavior)) return
  v.behavior = { ...v.behavior, voices: b.voices && { ...b.voices, readAt: b.voices.readAt ?? b.elapsedMs } }
}

/**
 * Whether the page of a finished visit may still send something that changes the result. Each reading
 * ends in an answer of its own, found or not, so this is false as soon as they are all in, which for
 * nearly every run is before the task is finished.
 */
function stillComing(v: Visit): boolean {
  // no script ran, so there is no page to send anything
  if (!v.jsBeacon && !v.fingerprint && !v.behavior && !v.webrtc) return false
  // the page did not do the submitting: it sends a last snapshot as it unloads, and then it is gone
  if (!v.sealed) return !v.unloaded
  const read = (kind: 'fingerprint' | 'webrtc') => !!v[kind] || v.failed.includes(kind)
  return !v.jsBeacon || !read('fingerprint') || (v.webrtcRequested !== false && !read('webrtc')) || (!!v.behavior && !voicesSettled(v.behavior))
}

/** The visit id an event carries. The server makes one per page load and everything the page sends echoes it. */
const visitId = (ev: RunEvent): string | null => (typeof ev.data?._v === 'string' ? ev.data._v : null)

const requestOf = (ev: RunEvent): ServerRequestData | null => {
  const d = ev.data ?? {}
  if (ev.kind === 'server_request') return d as ServerRequestData
  return ((d._req ?? d.request) as ServerRequestData | undefined) ?? null
}

const userAgent = (r: ServerRequestData | null | undefined) => r?.headers?.['user-agent'] ?? ''

function add(v: Visit, ev: RunEvent) {
  const d = ev.data ?? {}
  // A final verdict must replay identically even when duplicate reports arrive inside the grace period.
  if (v.completion && (!stillComing(v) || Date.parse(ev.created_at) - Date.parse(v.completion.at) > RECORD_CLOSES_MS)) return
  // A skipped reading does not keep the result open. Ignore it and its request if it arrives later.
  if (ev.kind === 'webrtc' && v.webrtcRequested === false) return
  if (d._req) v.requests.push(d._req as ServerRequestData)
  switch (ev.kind) {
    case 'server_request':
      v.requests.push(d as ServerRequestData)
      if (!v.page) v.page = d as ServerRequestData
      break
    case 'pixel':
      v.pixels.push({ variant: String(d.variant ?? 'img'), request: (d._req as ServerRequestData) ?? null })
      break
    case 'js_beacon':
      if (!v.jsBeacon) v.jsBeacon = d
      break
    case 'fingerprint':
      v.fingerprint = d as FingerprintData
      break
    case 'webrtc':
      if (!v.webrtc) v.webrtc = d as WebRtcEvent
      break
    case 'behavior':
      if (d.final === true) v.unloaded = true
      addSnapshot(v, d as BehaviorData)
      break
    case 'client_error':
      if (typeof d.where === 'string') v.failed.push(d.where)
      break
    case 'task_complete':
      if (!v.completion) {
        if (typeof d.webrtcRequested === 'boolean') v.webrtcRequested = d.webrtcRequested
        v.completion = {
          method: String(d.method ?? 'unknown'),
          via: typeof d.via === 'string' ? d.via : undefined,
          at: ev.created_at,
          decoy: typeof d.decoy === 'boolean' ? d.decoy : undefined,
          hidden: typeof d.hidden === 'string' ? d.hidden : undefined,
          wrongPhrase: typeof d.wrongPhrase === 'string' ? d.wrongPhrase : undefined,
          request: (d.request as ServerRequestData | undefined) ?? null,
        }
      }
      if (d.behavior) {
        v.sealed = true
        if (!v.behavior || d.behavior.elapsedMs >= v.behavior.elapsedMs) v.behavior = d.behavior
      }
      if (d.request) v.requests.push(d.request as ServerRequestData)
      break
    case 'task_wrong_code':
      v.wrongTyped.push(String(d.typed ?? ''))
      if (typeof d.hidden === 'string') v.wrongHidden.push(d.hidden)
      if (d.request) v.requests.push(d.request as ServerRequestData)
      break
  }
}

/**
 * Splits a run's events into visits. Events recorded before visits had ids all belong to one visit,
 * which is how such runs were always read. An event without an id in a newer run (a submission a
 * script built by hand) joins the latest visit from the same address and User-Agent, or else the
 * latest visit.
 */
function splitVisits(events: RunEvent[]): Visit[] {
  const visits: Visit[] = []
  const byId = new Map<string, Visit>()
  const open = (id: string | null, ev: RunEvent) => {
    const v: Visit = { id, at: ev.created_at, page: null, requests: [], pixels: [], jsBeacon: null, fingerprint: null, behavior: null, webrtc: null, completion: null, sealed: false, failed: [], unloaded: false, wrongTyped: [], wrongHidden: [] }
    visits.push(v)
    if (id) byId.set(id, v)
    return v
  }
  for (const ev of events) {
    const id = visitId(ev)
    let v: Visit | undefined
    if (id) v = byId.get(id) ?? open(id, ev)
    else {
      const req = requestOf(ev)
      if (req) v = [...visits].reverse().find((x) => x.requests[0] && x.requests[0].ip === req.ip && userAgent(x.requests[0]) === userAgent(req))
      v ??= visits[visits.length - 1] ?? open(null, ev)
    }
    add(v, ev)
  }
  return visits
}

/** How far a visit got, for choosing among visits when none finished the task. */
const reach = (v: Visit) => (v.behavior ? 3 : v.jsBeacon || v.fingerprint ? 2 : v.pixels.length ? 1 : 0) + (v.wrongTyped.length ? 0.5 : 0)

/** The visit that finished the task; when none did, the one that got furthest (the latest of equals). */
function assessedVisit(visits: Visit[]): Visit | null {
  const finished = visits.find((v) => v.completion)
  if (finished) return finished
  let best: Visit | null = null
  for (const v of visits) if (!best || reach(v) >= reach(best)) best = v
  return best
}

export function buildContext(run: Run, events: RunEvent[], now = Date.now()): SignalContext {
  const all = splitVisits(events)
  const v = assessedVisit(all)
  const visits: VisitSummary[] = all.map((x) => ({
    id: x.id,
    at: x.at,
    assessed: x === v,
    userAgent: middlewareReading(x.page) ? '' : userAgent(x.page ?? x.requests[0]),
    ip: uncertainAddress(x) ? null : (x.page ?? x.requests[0])?.ip ?? null,
    ranJs: !!(x.jsBeacon || x.fingerprint || x.behavior || x.webrtc),
    completed: !!x.completion,
    cookieFrom: x.page?.visitCookie ?? null,
  }))
  const base = {
    run,
    events,
    visits,
    page: v?.page ?? null,
    requests: v?.requests ?? [],
    pixels: v?.pixels ?? [],
    jsBeacon: v?.jsBeacon ?? null,
    fingerprint: v?.fingerprint ?? null,
    behavior: v?.behavior ?? null,
    webrtc: v?.webrtc ?? null,
    completion: v?.completion ?? null,
    wrongCodes: v?.wrongTyped.length ?? 0,
    wrongTyped: v?.wrongTyped ?? [],
    wrongHidden: v?.wrongHidden ?? [],
    settling: !!v?.completion && now - Date.parse(v.completion.at) < RECORD_CLOSES_MS && stillComing(v),
  }
  return { ...base, progress: computeProgress(base, now) }
}
