import type { Run, RunEvent } from '../types'
import type { RunProgress } from '../run-progress'
import type {
  BehaviorData,
  FingerprintData,
  ServerRequestData,
  WebRtcEvent,
} from '../probe-types'

/**
 * pass  = looks like an ordinary human browser
 * warn  = suspicious / weak evidence of automation
 * fail  = a site would very likely flag this
 * info  = recorded for comparison (fingerprints), no verdict
 * na    = not observed (the data needed for this check never arrived)
 */
export type SignalStatus = 'pass' | 'warn' | 'fail' | 'info' | 'na'

/** Plain-language meaning of each verdict, shown next to every signal's explanation. */
export const STATUS_MEANING: Record<SignalStatus, string> = {
  pass: 'Looks like an ordinary human browser.',
  warn: 'Suspicious, or weak evidence of automation.',
  fail: 'A site would very likely flag this.',
  info: 'Recorded for comparison only (e.g. fingerprints); no verdict.',
  na: 'Not observed: the data needed for this check never arrived.',
}

export type SignalCategory =
  | 'identity'
  | 'network'
  | 'javascript'
  | 'automation'
  | 'consistency'
  | 'fingerprint'
  | 'behavior'

export const CATEGORY_META: Record<SignalCategory, { label: string; blurb: string }> = {
  identity: {
    label: 'Declared identity',
    blurb: 'What the client says about itself in HTTP headers on the very first request.',
  },
  network: {
    label: 'Network',
    blurb: 'Where the request comes from: IP reputation, hosting vs. residential, TLS fingerprint.',
  },
  javascript: {
    label: 'JS execution',
    blurb: 'Whether the client runs JavaScript and loads page resources like a real browser.',
  },
  automation: {
    label: 'Automation tells',
    blurb: 'Artifacts that automation frameworks and headless browsers leave in the JS environment.',
  },
  consistency: {
    label: 'Consistency',
    blurb: 'Do the network, headers and browser environment tell the same story?',
  },
  fingerprint: {
    label: 'Fingerprints',
    blurb: 'Canvas / audio / WebGL / font fingerprints. Recorded so runs can be compared.',
  },
  behavior: {
    label: 'Behavior',
    blurb: 'How the page was used: mouse, keyboard, scrolling, timing.',
  },
}

export interface SignalResult {
  status: SignalStatus
  /** one-line human readable evidence */
  summary: string
  /** small structured evidence for the drill-down */
  evidence?: Record<string, any>
}

/** One load of the task page, as listed for the run: which client it was and how far it got. */
export interface VisitSummary {
  /** the id the server gave the page load; null for a run recorded before visits had ids */
  id: string | null
  /** when its first request arrived */
  at: string
  /** the visit the run is assessed from */
  assessed: boolean
  userAgent: string
  ip: string | null
  ranJs: boolean
  completed: boolean
  /** the earlier visit whose cookie this page request carried: the same browser coming back */
  cookieFrom: string | null
}

/**
 * A run is assessed from one visit: the page load that finished the task, or the one that got furthest
 * when nobody finished. Every field below except `events` and `visits` describes that visit only, so a
 * link that one client fetched and another completed is not read as a single blended client.
 */
export interface SignalContext {
  run: Run
  /** every stored event of the run, from all visits */
  events: RunEvent[]
  /** every visit, oldest first */
  visits: VisitSummary[]
  /** the server-side request for the task page HTML */
  page: ServerRequestData | null
  /** every server-observed request of the visit (page, pixels, events, submits) */
  requests: ServerRequestData[]
  pixels: { variant: string; request: ServerRequestData | null }[]
  jsBeacon: Record<string, any> | null
  fingerprint: FingerprintData | null
  behavior: BehaviorData | null
  /** what STUN servers reported as the browser's own address; null when the page sent no reading */
  webrtc: WebRtcEvent | null
  /**
   * `decoy`: whether the phrase was typed with the hidden decoy word; absent when nothing was typed.
   * `hidden`: what the submission put in the form's hidden field ('' for nothing); absent when no form
   * was submitted or the run predates the field.
   */
  completion: { method: string; via?: string; at: string; decoy?: boolean; hidden?: string; request: ServerRequestData | null } | null
  /** what each refused attempt put in the form's hidden field, for the attempts that recorded it */
  wrongHidden: string[]
  wrongCodes: number
  /** what was typed in each refused attempt */
  wrongTyped: string[]
  /** read-time run state (in progress / not completed / completed) */
  progress: RunProgress
}

export interface SignalDef {
  id: string
  name: string
  category: SignalCategory
  /** how strongly this signal contributes to the bot-likelihood score (0 = informational) */
  weight: number
  /** plain-language: how does a site know? */
  how: string
  /** what agents/tools do to avoid this detection */
  evade: string
  evaluate: (ctx: SignalContext) => SignalResult
}

export interface EvaluatedSignal {
  id: string
  status: SignalStatus
  summary: string
  evidence?: Record<string, any>
}
