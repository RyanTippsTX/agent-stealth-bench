/** Display a short observation about the assessed visit, independent of its score. */
import { hostingInferred } from './probe-types'
import type { SignalContext } from './signals/types'
import { matchBotKeywords } from './signals/ua'
import { middlewareReading, uncertainAddress } from './signals/middleware-reading'

/** Historical keys are retained for callers. They group observations, without identifying the operator. */
export type ToolTier = 'fetcher' | 'script' | 'cloud_browser' | 'automated_browser' | 'own_browser' | 'request_only'

export interface TierMeta {
  label: string
  what: string
  sees: string
  outcome: string
  /** Whether the group requires a reading from page JavaScript. */
  runsJs: boolean
  /** Legacy ordering for displaying descriptions. */
  exposure: number
}

export const TIER_META: Record<ToolTier, TierMeta> = {
  own_browser: {
    label: 'JavaScript observed',
    what: 'The page received a JavaScript reading. Both manual and automated visits can produce one.',
    sees: 'The page script reported at least one observation.',
    outcome: 'The operator and browser location remain unknown.',
    runsJs: true,
    exposure: 1,
  },
  automated_browser: {
    label: 'Automation marker observed',
    what: 'Page JavaScript reported and the visit included a WebDriver or headless browser marker.',
    sees: 'The WebDriver property was true or a request header mentioned a headless browser.',
    outcome: 'This marker can appear during testing and other legitimate automation.',
    runsJs: true,
    exposure: 2,
  },
  cloud_browser: {
    label: 'JavaScript · datacenter IP',
    what: 'The page received a JavaScript reading from a visit with a datacenter IP classification. A network relay can also explain that address.',
    sees: 'The IP lookup classified the request address as a datacenter address.',
    outcome: 'The browser’s location remains unknown.',
    runsJs: true,
    exposure: 3,
  },
  fetcher: {
    label: 'Agent or tool in User-Agent',
    what: 'The User-Agent matched an agent or tool keyword. The client supplies this header.',
    sees: 'A matching keyword appeared in the page request and no JavaScript reading arrived.',
    outcome: 'The header alone cannot verify the client or its capabilities.',
    runsJs: false,
    exposure: 4,
  },
  script: {
    label: 'HTTP client in User-Agent',
    what: 'The User-Agent contains an HTTP client or library name. The client supplies this header.',
    sees: 'A client name appeared in the page request and no JavaScript reading arrived.',
    outcome: 'The header alone cannot verify how the request was made.',
    runsJs: false,
    exposure: 5,
  },
  request_only: {
    label: 'No JavaScript reading',
    what: 'The page was requested but no JavaScript reading arrived. Scripts or reports may be delayed, blocked or disabled.',
    sees: 'A page request arrived without a corresponding JavaScript report.',
    outcome: 'The client type remains unknown.',
    runsJs: false,
    exposure: 6,
  },
}

export interface ObservedClient {
  tier: ToolTier
  js: boolean
  /** Null if the lookup did not supply a datacenter classification. */
  datacenter: boolean | null
  /** WebDriver or headless marker present. */
  automation: boolean
  userAgent: string
}

const HTTP_LIBRARY = /\b(curl|wget|python|httpx|aiohttp|urllib|node|undici|axios|got|go-http-client|okhttp|java|libwww|ruby|php|powershell|httpie)\b/i

type Observations = Pick<SignalContext, 'page' | 'jsBeacon' | 'fingerprint'> & Partial<Pick<SignalContext, 'behavior' | 'webrtc' | 'requests'>>

export function classifyObserved(ctx: Observations): ObservedClient | null {
  if (!ctx.page) return null
  const headers = middlewareReading(ctx.page) ? null : ctx.page.headers
  const userAgent = headers?.['user-agent'] ?? ''
  const js = !!(ctx.jsBeacon || ctx.fingerprint || ctx.behavior || ctx.webrtc)
  const intel = uncertainAddress(ctx) ? null : ctx.page.ipIntel
  const datacenter = intel?.ok && !hostingInferred(intel) ? intel.isDatacenter ?? null : null
  const automation = ctx.fingerprint?.webdriver === true || /headless/i.test(userAgent) || /headless/i.test(headers?.['sec-ch-ua'] ?? '')
  let tier: ToolTier
  if (!js) {
    if (HTTP_LIBRARY.test(userAgent) && !/mozilla/i.test(userAgent)) tier = 'script'
    else if (matchBotKeywords(userAgent).length) tier = 'fetcher'
    else tier = 'request_only'
  } else if (automation) tier = 'automated_browser'
  else if (datacenter) tier = 'cloud_browser'
  else tier = 'own_browser'
  return { tier, js, datacenter, automation, userAgent }
}
