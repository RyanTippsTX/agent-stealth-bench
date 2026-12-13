import type { Run, RunEvent } from '../types'
import type { RunProgress } from '../run-progress'
import type {
  BehaviorData,
  FingerprintData,
  ServerRequestData,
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
  evidence?: Record<string, unknown>
}

export interface SignalContext {
  run: Run
  events: RunEvent[]
  /** the first server-side request for the run page HTML */
  page: ServerRequestData | null
  /** every server-observed request (page, pixels, events, submits) */
  requests: ServerRequestData[]
  pixels: { variant: string; request: ServerRequestData | null }[]
  jsBeacon: Record<string, any> | null
  fingerprint: FingerprintData | null
  behavior: BehaviorData | null
  completion: { method: string; via?: string; at: string } | null
  wrongCodes: number
  humanReport: { reported: string; match: boolean } | null
  /** the tool name the agent said it used, pasted in by the owner */
  toolReport: string | null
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
  /** what agents/tools do to avoid this detection (used for the generated SKILL.md) */
  evade: string
  evaluate: (ctx: SignalContext) => SignalResult
}

export interface EvaluatedSignal {
  id: string
  status: SignalStatus
  summary: string
  evidence?: Record<string, unknown>
}
