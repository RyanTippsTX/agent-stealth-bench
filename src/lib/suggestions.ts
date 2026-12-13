/**
 * Known AI products, shown in the product picker, and the generic parts every product is tested on.
 *
 * Only product names live here. Which web tools a product has changes every few months (modes get
 * renamed, apps get retired), so the test never names a tool: it asks for a kind of access
 * ("a plain page fetch", "your best browser"), the agent picks and names the tool, and the report
 * labels each run by what actually showed up.
 *
 * Product names last checked against the web: 2026-12-13.
 */

/** A kind of web access the prompt asks for. `any` = no expectation (control runs, scripts you run yourself). */
export type PartKind = 'fetch' | 'browser' | 'any'

export interface PartMeta {
  /** stored as the subject's tool, shown until the agent's own tool name is recorded */
  label: string
  /** shown in the form */
  blurb: string
  /** what the prompt asks the agent to use */
  ask: string
}

export const PARTS: Record<PartKind, PartMeta> = {
  fetch: {
    label: 'Page fetch (no browser)',
    blurb: 'How it looks when it just reads a link: the page is downloaded, nothing is rendered or clicked.',
    ask: 'a plain page fetch. Use your simplest tool for downloading a web page without a browser (a fetch or "read URL" tool, or curl)',
  },
  browser: {
    label: 'Best browser tool',
    blurb: 'How it looks when it really browses: the most capable browser it can drive, ideally on your own computer.',
    ask: 'a real browser. Use the most capable browser tool you have, one that loads the page, runs its JavaScript and lets you type and click. If you have several, prefer a browser on my own computer (my own Chrome, a browser extension, a desktop app\'s built-in browser) over one in the cloud',
  },
  any: {
    label: 'Web tool',
    blurb: 'One visit with whatever you point at the page.',
    ask: 'whichever single web tool you would normally use',
  },
}

/** Label for an extra browser run made from another app or mode of the same product. */
export const EXTRA_BROWSER = 'Another browser tool'

/** Which kind of access a subject was asked for, from its stored tool label. Older and custom subjects are `any`. */
export function partOf(tool: string | null | undefined): PartKind {
  const t = (tool ?? '').trim()
  if (t === PARTS.fetch.label) return 'fetch'
  if (t === PARTS.browser.label || t.startsWith(EXTRA_BROWSER)) return 'browser'
  return 'any'
}

export interface KnownAgent {
  agent: string
  /** Vendor / category, shown as secondary text. */
  group: string
  /** Parts tested by default. Most products get both; browser-only products and things you run yourself differ. */
  parts: PartKind[]
}

export const HUMAN_AGENT = 'Human'
const BOTH: PartKind[] = ['fetch', 'browser']

const AGENTS: [agent: string, group: string, parts?: PartKind[]][] = [
  // assistants
  ['ChatGPT', 'OpenAI'],
  ['Claude', 'Anthropic'],
  ['Gemini', 'Google'],
  ['Grok', 'xAI'],
  ['Grok Bot', 'xAI'],
  ['Microsoft Copilot', 'Microsoft'],
  ['Muse', 'Meta'],
  ['Perplexity', 'Perplexity'],
  ['Manus', 'Manus'],
  ['Genspark', 'Genspark'],
  ['OpenClaw', 'Open source'],
  // AI browsers: the product is the browser
  ['Perplexity Comet', 'AI browser', ['browser']],
  ['Dia', 'AI browser', ['browser']],
  ['Opera Neon', 'AI browser', ['browser']],
  // coding agents
  ['Claude Code', 'Coding agent'],
  ['Codex', 'Coding agent'],
  ['Antigravity', 'Coding agent'],
  ['GitHub Copilot', 'Coding agent'],
  ['Grok Build (formerly Cursor)', 'Coding agent'],
  // things you run yourself
  ['Playwright', 'Developer tool', ['any']],
  ['Puppeteer', 'Developer tool', ['any']],
  ['Selenium', 'Developer tool', ['any']],
  ['Browser Use', 'Developer tool', ['any']],
  ['Browserbase', 'Developer tool', ['any']],
  ['Amazon Nova Act', 'Developer tool', ['any']],
  ['HTTP script (curl, Python)', 'Developer tool', ['any']],
]

/** Human (the baseline) first, then the rest in catalog order. */
export const KNOWN_AGENTS: KnownAgent[] = [
  { agent: HUMAN_AGENT, group: 'Baseline', parts: ['any'] },
  ...AGENTS.map(([agent, group, parts]) => ({ agent, group, parts: parts ?? BOTH })),
]

/** Case-insensitive lookup; returns undefined for custom products. */
export function findAgent(name: string): KnownAgent | undefined {
  const n = name.trim().toLowerCase()
  if (!n) return undefined
  return KNOWN_AGENTS.find((a) => a.agent.toLowerCase() === n)
}

/** Parts to test by default for a product, known or not. */
export function defaultParts(agent: string): PartKind[] {
  return findAgent(agent)?.parts ?? BOTH
}
