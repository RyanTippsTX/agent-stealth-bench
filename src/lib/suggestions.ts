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

/**
 * What a run asks the agent for.
 * - `browser`: the main test. The agent's most capable web tool, which should be a real browser.
 * - `fetch`: an optional extra. A plain page download, to see how "it just read the link" looks.
 * - `any`: no expectation (control runs, scripts and frameworks you run yourself).
 */
export type PartKind = 'browser' | 'fetch' | 'any'

export interface PartMeta {
  /** stored as the subject's tool */
  label: string
  /** what the prompt asks the agent to use */
  ask: string
}

export const PARTS: Record<PartKind, PartMeta> = {
  browser: {
    label: 'Best web tool',
    ask: 'the most capable web tool you have: the one you would pick to log in to a website and use it. It should load the page in a real browser, run its JavaScript and let you type and click. If you have several, prefer a browser on my own computer (my own Chrome, a browser extension, a desktop app\'s built-in browser) over one in the cloud',
  },
  fetch: {
    label: 'Page fetch (no browser)',
    ask: 'a plain page fetch. Use your simplest tool for downloading a web page without a browser (a fetch or "read URL" tool, or curl)',
  },
  any: {
    label: 'Web tool',
    ask: 'whichever single web tool you would normally use',
  },
}

/** Which kind of access a subject was asked for, from its stored tool label. Older and custom subjects are `any`. */
export function partOf(tool: string | null | undefined): PartKind {
  const t = (tool ?? '').trim()
  if (t === PARTS.browser.label) return 'browser'
  if (t === PARTS.fetch.label) return 'fetch'
  return 'any'
}

export interface KnownAgent {
  agent: string
  /** Vendor / category, shown as secondary text. */
  group: string
  /** True for things you run yourself (a control run, a script, a framework): there is no agent to choose a tool. */
  selfRun?: boolean
}

export const HUMAN_AGENT = 'Human'
const AGENTS: [agent: string, group: string, selfRun?: boolean][] = [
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
  ['Perplexity Comet', 'AI browser'],
  ['Dia', 'AI browser'],
  ['Opera Neon', 'AI browser'],
  // coding agents
  ['Claude Code', 'Coding agent'],
  ['Codex', 'Coding agent'],
  ['Antigravity', 'Coding agent'],
  ['GitHub Copilot', 'Coding agent'],
  ['Grok Build (formerly Cursor)', 'Coding agent'],
  // things you run yourself
  ['Playwright', 'Developer tool', true],
  ['Puppeteer', 'Developer tool', true],
  ['Selenium', 'Developer tool', true],
  ['Browser Use', 'Developer tool', true],
  ['Browserbase', 'Developer tool', true],
  ['Amazon Nova Act', 'Developer tool', true],
  ['HTTP script (curl, Python)', 'Developer tool', true],
]

/** Human (the baseline) first, then the rest in catalog order. */
export const KNOWN_AGENTS: KnownAgent[] = [
  { agent: HUMAN_AGENT, group: 'Baseline', selfRun: true },
  ...AGENTS.map(([agent, group, selfRun]) => ({ agent, group, selfRun })),
]

/** Case-insensitive lookup; returns undefined for custom products. */
export function findAgent(name: string): KnownAgent | undefined {
  const n = name.trim().toLowerCase()
  if (!n) return undefined
  return KNOWN_AGENTS.find((a) => a.agent.toLowerCase() === n)
}

/** The main thing to test for a product, known or not. */
export function mainPart(agent: string): PartKind {
  return findAgent(agent)?.selfRun ? 'any' : 'browser'
}

/** Row title for a test: the product, plus the user's own label for a variant ("via home network"). */
export function testName(agent: string, label?: string | null, kind: PartKind = 'browser'): string {
  return [agent.trim(), label?.trim(), kind === 'fetch' ? 'page fetch' : ''].filter(Boolean).join(' · ').slice(0, 120)
}
