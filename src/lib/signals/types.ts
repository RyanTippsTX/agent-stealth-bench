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
  | 'challenge'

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
    blurb: 'Canvas, audio, WebGL and GPU fingerprints. Recorded so runs can be compared. None of them is scored.',
  },
  behavior: {
    label: 'Behavior',
    blurb: 'How the visitor moved, clicked, typed and scrolled, read silently from whatever it did. Nothing here is asked of the visitor.',
  },
  challenge: {
    label: 'Challenges',
    blurb: 'What the page put in front of the visitor: a button to hold and a slider to drag, as sites show visitors they doubt, and two traps, a field and a word that are in the page\'s code but not on screen, which only a program reads.',
  },
}

/**
 * Who runs a check like this one. A run's result follows from the widest kind of site that would have
 * caught it, so a tell that only the strictest sites look for is never counted as if every site did.
 * Each kind of site is taken to run its own checks and every wider one.
 */
export type Reach = 'basic' | 'common' | 'advanced' | 'beyond'

/** The kinds of site, widest first. `beyond` is no site at all: readings only this benchmark takes, which are never scored. */
export const REACH_ORDER: Reach[] = ['basic', 'common', 'advanced', 'beyond']

export const REACH_META: Record<Reach, { label: string; short: string; who: string }> = {
  basic: {
    label: 'Sites with minimal bot protection',
    short: 'Minimal',
    who: 'The first things any bot filter looks at: what the request says about itself, where it comes from, whether JavaScript runs, and the flags automation leaves switched on. A firewall rule or a free bot filter is enough.',
  },
  common: {
    label: 'Sites with standard bot protection',
    short: 'Standard',
    who: 'What bot-management products check on the sites that buy them: whether the browser is what it claims to be, what automation leaves behind in the page, the TLS handshake, form traps, and input no hand could produce.',
  },
  advanced: {
    label: 'Sites with strict bot protection',
    short: 'Strict',
    who: 'What only the most heavily defended sites look at: how the mouse, keys and scrolling move in detail, deeper contradictions between a browser and the system it claims to run on, and the address behind a proxy.',
  },
  beyond: {
    label: 'This benchmark only',
    short: 'Beyond',
    who: 'Readings that go past what websites are known to check. They are kept for information and are not scored: the stealth score rests only on what sites do.',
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
  /**
   * How much one result of this check proves, 1 to 5 (0 = recorded only, never flagged). A fail counts its
   * weight and a warn half of it toward what a site would see; a fail at weight 5 is conclusive alone.
   */
  weight: number
  /** who runs a check like this (see Reach) */
  reach: Reach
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
