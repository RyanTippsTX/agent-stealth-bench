/**
 * The handful of fundamentally different ways an agent can reach a website. Most of what a site can
 * learn about a visit follows from which of these it is, so the product report explains results
 * through them, and each run is checked against the type its tool was supposed to be.
 */
import type { SignalContext } from './signals/types'

export type ToolTier = 'human' | 'fetcher' | 'script' | 'search' | 'cloud_browser' | 'automated_browser' | 'own_browser'

export interface TierMeta {
  label: string
  /** one line: what this is */
  what: string
  /** what a website sees when this shows up */
  sees: string
  /** what that means in practice */
  outcome: string
  /** real browsers run JavaScript; fetchers and scripts don't */
  runsJs: boolean
  /** lower = harder for a site to tell from a person; used to order explanations */
  exposure: number
}

export const TIER_META: Record<ToolTier, TierMeta> = {
  human: {
    label: 'You, by hand',
    what: 'A person using their everyday browser. The baseline everything else is compared with.',
    sees: 'A home or mobile IP, a normal browser, and messy human mouse, keyboard and scroll input.',
    outcome: 'Passes nearly everything. If your own control run fails a check, read that check as noise.',
    runsJs: true,
    exposure: 0,
  },
  own_browser: {
    label: 'Your own browser',
    what: 'The agent acts inside the browser you already use, through an extension or a built-in assistant.',
    sees: 'Your IP address, your real browser and its history of cookies. Only the input can look robotic: instant typing, clicks with no mouse movement.',
    outcome: 'The hardest kind to tell from you. What gives it away is how it types, clicks and scrolls, and those are habits an agent can change.',
    runsJs: true,
    exposure: 1,
  },
  automated_browser: {
    label: 'Automated browser on your machine',
    what: 'A browser started and driven by an automation framework (Playwright, Puppeteer, Selenium, the DevTools protocol).',
    sees: 'Your IP address, but a fresh profile with no history, and often a flag the framework leaves in the page such as navigator.webdriver.',
    outcome: 'A good network identity with a tell-tale browser. Sites that check for automation flags catch it; sites that only check the IP do not.',
    runsJs: true,
    exposure: 2,
  },
  cloud_browser: {
    label: 'Browser in the cloud',
    what: 'A real browser running in a datacenter (the vendor\'s or a browser-hosting service), operated by the agent.',
    sees: 'A real browser, but the request comes from a cloud provider\'s IP range instead of a home connection, usually with automation flags and robotic input.',
    outcome: 'Runs every page correctly, yet the IP address alone is enough for many sites to challenge or block it. Nothing the agent does inside the page changes its IP.',
    runsJs: true,
    exposure: 3,
  },
  script: {
    label: 'HTTP script',
    what: 'A command-line HTTP client such as curl or Python requests, run in a sandbox or on your machine.',
    sees: 'One bare request: a library name as the user agent, almost no headers, no JavaScript, no images loaded.',
    outcome: 'The easiest kind to spot. Fine for APIs and plain pages; blocked on the first request by any site that checks.',
    runsJs: false,
    exposure: 5,
  },
  fetcher: {
    label: 'Server-side fetcher',
    what: 'The vendor\'s servers download the page and hand the text to the model. Nothing is rendered or clicked.',
    sees: 'A request from the vendor\'s datacenter that usually names itself in the user agent (ChatGPT-User, Claude-User), with no JavaScript and no input at all.',
    outcome: 'It announces itself, so sites that allow that bot let it through and sites that don\'t refuse it. It cannot log in, click or pass a challenge.',
    runsJs: false,
    exposure: 4,
  },
  search: {
    label: 'Search index',
    what: 'A search engine query. The agent reads a search provider\'s stored copy and never contacts the site itself.',
    sees: 'Nothing from the agent. Only the search provider\'s crawler ever visited, at some earlier time.',
    outcome: 'Cannot be tested here: a private test link is not in any search index. It also cannot reach pages behind a login or fresh content.',
    runsJs: false,
    exposure: 6,
  },
}

/** Search tools can't open a private link, so they can't be benchmarked. */
export const isTestable = (tier: ToolTier | undefined) => tier !== 'search'

export interface ObservedClient {
  /** the type of client the evidence points to */
  tier: ToolTier
  js: boolean
  /** null = no IP reputation data */
  datacenter: boolean | null
  automation: boolean
  userAgent: string
}

const HTTP_LIBRARY = /\b(curl|wget|python|httpx|aiohttp|urllib|node|undici|axios|got|go-http-client|okhttp|java|libwww|ruby|php|powershell|httpie)\b/i

/** What actually showed up, judged from the evidence alone. Null until the task page has been fetched. */
export function classifyObserved(ctx: Pick<SignalContext, 'page' | 'jsBeacon' | 'fingerprint'>): ObservedClient | null {
  if (!ctx.page) return null
  const userAgent = ctx.page.headers['user-agent'] ?? ''
  const js = !!ctx.jsBeacon || !!ctx.fingerprint
  const intel = ctx.page.ipIntel
  const datacenter = intel?.ok ? !!(intel.isDatacenter || intel.isProxy || intel.isVpn || intel.isTor) : null
  const automation = ctx.fingerprint?.webdriver === true || /HeadlessChrome/i.test(userAgent)
  let tier: ToolTier
  if (!js) tier = !userAgent || (HTTP_LIBRARY.test(userAgent) && !/mozilla/i.test(userAgent)) ? 'script' : 'fetcher'
  else if (datacenter) tier = 'cloud_browser'
  else if (automation) tier = 'automated_browser'
  else tier = 'own_browser'
  return { tier, js, datacenter, automation, userAgent }
}

export interface TierCheck {
  /** true when a different kind of tool than the one asked for did the visit */
  mismatch: boolean
  message: string
}

/**
 * Compares the tool the human asked for with what arrived. Only the clear case counts as a mismatch:
 * a browser was asked for and something without JavaScript came (or the reverse). Differences inside
 * the browser family (cloud vs. local) depend on IP data and VPNs, so they are reported, not flagged.
 */
export function checkTier(expected: ToolTier | undefined, observed: ObservedClient | null): TierCheck | null {
  if (!observed || !expected) return null
  const seen = `What showed up looks like: ${TIER_META[observed.tier].label}.`
  const exp = TIER_META[expected]
  if (exp.runsJs !== observed.js) {
    return {
      mismatch: true,
      message: exp.runsJs
        ? `Expected a browser, but the visit ran no JavaScript. ${seen} The agent may have used a different tool than the one named.`
        : `Expected a tool that only downloads the page, but the visit ran JavaScript like a real browser. ${seen} The agent may have used a different tool than the one named.`,
    }
  }
  if (expected === 'human' || expected === observed.tier) return { mismatch: false, message: `Matches the tool that was asked for (${TIER_META[observed.tier].label}).` }
  if (exp.runsJs) return { mismatch: false, message: `A browser, as expected. ${seen}` }
  return { mismatch: false, message: `No JavaScript, as expected. ${seen}` }
}
