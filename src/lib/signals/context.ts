import type { Run, RunEvent } from '../types'
import type { BehaviorData, FingerprintData, ServerRequestData } from '../probe-types'
import type { SignalContext } from './types'
import { computeProgress } from '../run-progress'

export function buildContext(run: Run, events: RunEvent[], now = Date.now()): SignalContext {
  const requests: ServerRequestData[] = []
  let page: ServerRequestData | null = null
  const pixels: SignalContext['pixels'] = []
  let jsBeacon: Record<string, any> | null = null
  let fingerprint: FingerprintData | null = null
  let behavior: BehaviorData | null = null
  let completion: SignalContext['completion'] = null
  let wrongCodes = 0
  let humanReport: SignalContext['humanReport'] = null
  let toolReport: string | null = null

  for (const ev of events) {
    const d = ev.data ?? {}
    if (d._req) requests.push(d._req as ServerRequestData)
    switch (ev.kind) {
      case 'server_request':
        requests.push(d as ServerRequestData)
        if (!page) page = d as ServerRequestData
        break
      case 'pixel':
        pixels.push({ variant: String(d.variant ?? 'img'), request: (d._req as ServerRequestData) ?? null })
        break
      case 'js_beacon':
        if (!jsBeacon) jsBeacon = d
        break
      case 'fingerprint':
        fingerprint = d as FingerprintData
        break
      case 'behavior':
        // behavior is flushed as cumulative snapshots: keep the latest (most complete)
        if (!behavior || (d.elapsedMs ?? 0) >= behavior.elapsedMs) behavior = d as BehaviorData
        break
      case 'task_complete':
        if (!completion) completion = { method: String(d.method ?? 'unknown'), via: typeof d.via === 'string' ? d.via : undefined, at: ev.created_at }
        if (d.behavior && (!behavior || d.behavior.elapsedMs >= behavior.elapsedMs)) behavior = d.behavior
        if (d.request) requests.push(d.request as ServerRequestData)
        break
      case 'task_wrong_code':
        wrongCodes++
        if (d.request) requests.push(d.request as ServerRequestData)
        break
      case 'human_report':
        humanReport = { reported: String(d.reported ?? ''), match: !!d.match }
        break
      case 'tool_report':
        toolReport = String(d.tool ?? '').trim() || null
        break
    }
  }
  const base = { run, events, page, requests, pixels, jsBeacon, fingerprint, behavior, completion, wrongCodes, humanReport, toolReport }
  return { ...base, progress: computeProgress(base, now) }
}
