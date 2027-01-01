import type { Run, RunEvent } from '../types'
import type { RunProgress } from '../run-progress'
import type {
  BehaviorData,
  FingerprintData,
  ServerRequestData,
  WebRtcEvent,
} from '../probe-types'

/** A check describes a reading from this visit. Its definition determines whether it can score. */
export type SignalStatus = 'pass' | 'warn' | 'fail' | 'info' | 'na'

/** Plain-language meaning of each status, also used in signal explanations. */
export const STATUS_MEANING: Record<SignalStatus, string> = {
  pass: 'The reading met this check’s criteria. It adds no points.',
  warn: 'A warning adds half the check’s weight if scored.',
  fail: 'A failure adds the check’s full weight if scored.',
  info: 'Recorded for context only. It adds no points.',
  na: 'The reading was missing or the check did not apply. It adds no points.',
}

export type SignalCategory =
  | 'identity'
  | 'network'
  | 'javascript'
  | 'automation'
  | 'consistency'
  | 'fingerprint'
  | 'behavior'
  | 'challenge'

export const CATEGORY_META: Record<SignalCategory, { label: string; blurb: string }> = {
  identity: {
    label: 'Declared identity',
    blurb: 'What the client says about itself in HTTP headers on the very first request.',
  },
  network: {
    label: 'Network',
    blurb: 'Network information associated with the request, including IP classifications and the TLS handshake.',
  },
  javascript: {
    label: 'JS execution',
    blurb: 'Which page resources were requested and which JavaScript reports arrived.',
  },
  automation: {
    label: 'Automation indicators',
    blurb: 'Browser settings and page features that can be associated with automation.',
  },
  consistency: {
    label: 'Consistency',
    blurb: 'How the network, request headers and browser readings compare.',
  },
  fingerprint: {
    label: 'Fingerprints',
    blurb: 'Canvas, audio, WebGL and GPU readings for comparison only. These checks are unscored.',
  },
  behavior: {
    label: 'Behavior',
    blurb: 'Pointer movement, clicks, typing and scrolling recorded during the visit.',
  },
  challenge: {
    label: 'Task checks',
    blurb: 'How the slider and hold button were used, and whether the submission included hidden content.',
  },
}

/** The first benchmark rule set that includes a check. The original keys are kept for consumers. */
export type Reach = 'basic' | 'common' | 'advanced' | 'beyond'

/** Each set includes the preceding sets. `beyond` is outside all three sets. */
export const REACH_ORDER: Reach[] = ['basic', 'common', 'advanced', 'beyond']

export const REACH_META: Record<Reach, { label: string; short: string; who: string }> = {
  basic: {
    label: 'Core rule set',
    short: 'Core',
    who: 'Core checks request headers, network information, page reports, cookies and explicit browser automation markers.',
  },
  common: {
    label: 'Extended rule set',
    short: 'Extended',
    who: 'Extended includes Core and adds checks on browser consistency, the TLS handshake, form submissions and input events.',
  },
  advanced: {
    label: 'Full rule set',
    short: 'Full',
    who: 'Full includes Extended and adds detailed interaction, device and network checks. It covers every scored check.',
  },
  beyond: {
    label: 'Outside the rule sets',
    short: 'Unscored',
    who: 'These readings provide context and never contribute to the score.',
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
  completion: { method: string; via?: string; at: string; decoy?: boolean; hidden?: string; wrongPhrase?: string; request: ServerRequestData | null } | null
  /** what each refused attempt put in the form's hidden field, for the attempts that recorded it */
  wrongHidden: string[]
  /** the task is finished and the page may still send a reading that changes the result (a few seconds at most) */
  settling: boolean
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
  /** Model weight from 1 to 5. A warning contributes half. Weight 0 excludes a check from scoring. */
  weight: number
  /** first rule set to include this check (see Reach) */
  reach: Reach
  /** how this check takes and interprets its reading */
  how: string
  /** Alternative explanations for the reading. */
  otherCauses: string
  evaluate: (ctx: SignalContext) => SignalResult
}

export interface EvaluatedSignal {
  id: string
  status: SignalStatus
  summary: string
  evidence?: Record<string, any>
}
