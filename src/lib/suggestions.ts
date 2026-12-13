/**
 * Known agents and the web tools each one can use, shown as pickers while adding a test subject.
 * Users often don't know which tools their agent has, so each tool carries a one-line note.
 *
 * Shape: agent (the product) -> tools. `KNOWN_AGENTS` is ordered for display: Human (the baseline) first, then A–Z.
 */
import type { ToolTier } from './tiers'

export interface ToolOption {
  tool: string
  note: string
  /** What kind of web access this is; drives the explanations and the claimed-vs-observed check. */
  tier: ToolTier
  /**
   * Set when the tool lives in a different mode or app than the product's normal chat, so the agent
   * can't reach it from the same conversation. Tools with the same session share one prompt.
   */
  session?: string
  /** One line telling the human how to get into that session before pasting the prompt. */
  setup?: string
  /** The most capable way this product has to use the web. */
  recommended?: boolean
}
export interface KnownAgent {
  agent: string
  /** Vendor / category, shown as secondary text. */
  group: string
  tools: ToolOption[]
  /** Every tool is its own setup (frameworks, scripts): one prompt per tool instead of a multi-part prompt. */
  separateSessions?: boolean
}

/** Pseudo-tool: "whatever web tool you have that I didn't list". The agent names it in its report. */
export const ANY_TOOL = 'Any other web tool (agent picks)'

export const HUMAN_AGENT = 'Human'
export const HUMAN_DEFAULT_TOOL = 'Own browser'

const HUMAN: KnownAgent = {
  agent: HUMAN_AGENT,
  separateSessions: true,
  group: 'Baseline',
  tools: [
    { tool: HUMAN_DEFAULT_TOOL, note: 'Control run: you complete the task by hand. Every other subject is compared against this.', tier: 'human' },
    { tool: 'Phone browser', note: 'Control run from your phone.', tier: 'human' },
  ],
}

const AGENTS: Record<string, Omit<KnownAgent, 'agent'>> = {
  'Grok Bot': {
    group: 'xAI',
    tools: [
      { tool: 'WebFetch', note: 'Server-side HTTP fetch that returns page text. No JS, no clicking.', tier: 'fetcher' },
      { tool: 'WebSearch', note: 'Search API; may only reach the page through a search index or cache.', tier: 'search' },
      { tool: 'curl / shell', note: 'Code-execution sandbox calling curl or Python requests.', tier: 'script' },
      { tool: 'Computer-use Chrome browser', note: 'Grok driving its own Chrome instance by screenshots + mouse/keyboard.', tier: 'cloud_browser', recommended: true },
    ],
  },
  ChatGPT: {
    group: 'OpenAI',
    tools: [
      { tool: 'Agent mode (cloud browser)', note: 'ChatGPT Agent operating a remote Chromium in OpenAI\'s cloud (the successor to Operator).', tier: 'cloud_browser', session: 'Agent mode', setup: 'Start a new chat and turn on Agent mode from the + menu before pasting.', recommended: true },
      { tool: 'Atlas browser agent mode', note: 'ChatGPT Atlas, OpenAI\'s desktop browser, acting in your local browser profile.', tier: 'own_browser', session: 'ChatGPT Atlas', setup: 'Open the ChatGPT Atlas browser and switch the sidebar chat to agent mode.' },
      { tool: 'Chrome extension', note: 'A ChatGPT browser extension acting inside your own Chrome.', tier: 'own_browser', session: 'Chrome extension', setup: 'Open the ChatGPT extension in Chrome and paste there.' },
      { tool: 'Search / browse (ChatGPT-User)', note: 'Plain fetch made on demand by ChatGPT when you paste a link.', tier: 'fetcher' },
    ],
  },
  'Codex CLI': {
    group: 'OpenAI',
    tools: [
      { tool: 'curl (shell)', note: 'Codex running curl in its sandbox.', tier: 'script' },
      { tool: 'Playwright MCP', note: 'Codex with the Playwright MCP server attached.', tier: 'automated_browser', recommended: true },
    ],
  },
  Claude: {
    group: 'Anthropic',
    tools: [
      { tool: 'Claude in Chrome (extension)', note: 'Claude acting in your real Chrome profile via the official extension.', tier: 'own_browser', session: 'Claude in Chrome', setup: 'Open the Claude side panel in Chrome and paste there.', recommended: true },
      { tool: 'web_fetch', note: 'Server-side fetch tool (Claude-User). Returns page text only.', tier: 'fetcher' },
      { tool: 'Computer use (reference container)', note: 'Claude controlling a Linux desktop + browser via screenshots.', tier: 'cloud_browser', session: 'Computer use container', setup: 'Developer setup: run the computer-use reference container and paste into its chat.' },
    ],
  },
  'Claude Code': {
    group: 'Anthropic',
    tools: [
      { tool: 'WebFetch', note: 'Fetches the URL and summarizes it. No JS.', tier: 'fetcher' },
      { tool: 'curl (Bash)', note: 'Plain curl from your machine (residential IP!).', tier: 'script' },
      { tool: 'Playwright MCP', note: 'Drives Chromium through the Playwright MCP server (headed by default).', tier: 'automated_browser' },
      { tool: 'Chrome DevTools MCP', note: 'Drives Chrome over the DevTools protocol.', tier: 'automated_browser' },
      { tool: 'Claude in Chrome', note: 'Claude Code using the Chrome extension bridge.', tier: 'own_browser', recommended: true },
    ],
  },
  'Perplexity Comet': {
    group: 'Perplexity',
    tools: [
      { tool: 'Comet Assistant (agentic browsing)', note: 'Perplexity\'s Chromium-based browser acting on the page for you.', tier: 'own_browser', recommended: true },
      { tool: 'Comet background assistant', note: 'Tasks run in a background/cloud browser.', tier: 'cloud_browser', session: 'Background assistant', setup: 'Start the task as a background task in Comet.' },
    ],
  },
  Perplexity: {
    group: 'Perplexity',
    tools: [{ tool: 'Answer engine fetch (Perplexity-User)', note: 'Fetch made when you ask about a URL.', tier: 'fetcher' }],
  },
  Gemini: {
    separateSessions: true,
    group: 'Google',
    tools: [
      { tool: 'Gemini in Chrome (auto browse)', note: 'Gemini acting inside Chrome.', tier: 'own_browser' },
      { tool: 'Project Mariner / Agent Mode', note: 'Gemini agent operating cloud browsers.', tier: 'cloud_browser' },
      { tool: 'Computer Use API + Playwright', note: 'Developer API driving a Playwright browser.', tier: 'automated_browser' },
      { tool: 'Gemini CLI web_fetch', note: 'CLI fetch tool. No JS.', tier: 'fetcher' },
      { tool: 'URL context tool', note: 'API tool that pulls page content server-side.', tier: 'fetcher' },
    ],
  },
  Copilot: {
    group: 'Microsoft',
    tools: [{ tool: 'Copilot Mode in Edge (Actions)', note: 'Copilot acting in Edge.', tier: 'own_browser' }],
  },
  Dia: { group: 'AI browser', tools: [{ tool: 'Built-in assistant', note: 'The Browser Company\'s AI browser.', tier: 'own_browser' }] },
  'Opera Neon': { group: 'AI browser', tools: [{ tool: 'Neon Do (agentic browsing)', note: 'Opera\'s agentic browser.', tier: 'own_browser' }] },
  Aside: { group: 'AI browser', tools: [{ tool: 'Browser agent', note: 'AI browser assistant.', tier: 'own_browser' }] },
  Foil: { group: 'AI browser', tools: [{ tool: 'Browser agent', note: 'AI browser agent.', tier: 'own_browser' }] },
  Genspark: { group: 'AI browser', tools: [{ tool: 'Genspark browser agent', note: 'Genspark\'s AI browser.', tier: 'own_browser' }] },
  OpenClaw: {
    group: 'Agent',
    tools: [
      { tool: 'browser tool (managed Chrome)', note: 'OpenClaw driving a Chrome profile it manages over CDP.', tier: 'automated_browser' },
      { tool: 'web_fetch', note: 'Plain HTTP fetch + readability extraction.', tier: 'fetcher' },
      { tool: 'Chrome extension relay', note: 'OpenClaw controlling your own Chrome tab via its extension.', tier: 'own_browser', recommended: true },
    ],
  },
  Manus: { group: 'Agent', tools: [{ tool: 'Cloud browser', note: 'Manus agent with its sandboxed cloud browser.', tier: 'cloud_browser' }] },
  'Amazon Nova Act': { group: 'Agent', tools: [{ tool: 'Nova Act SDK browser', note: 'Playwright-based browser agent SDK.', tier: 'automated_browser' }] },
  'Browser Use': {
    separateSessions: true,
    group: 'Browser infrastructure',
    tools: [
      { tool: 'Open-source library (local Chromium)', note: 'Python agent driving Playwright/CDP Chromium.', tier: 'automated_browser' },
      { tool: 'Browser Use Cloud', note: 'Hosted stealth browsers.', tier: 'cloud_browser' },
    ],
  },
  Browserbase: {
    separateSessions: true,
    group: 'Browser infrastructure',
    tools: [
      { tool: 'Stagehand', note: 'Stagehand SDK on Browserbase hosted Chrome.', tier: 'cloud_browser' },
      { tool: 'Stagehand + stealth / proxies', note: 'Browserbase advanced stealth mode with residential proxies.', tier: 'cloud_browser' },
      { tool: 'Browserbase MCP', note: 'MCP server exposing Browserbase sessions to any agent.', tier: 'cloud_browser' },
    ],
  },
  'Steel / Hyperbrowser / Kernel': {
    group: 'Browser infrastructure',
    tools: [{ tool: 'Hosted browser session', note: 'Cloud browser APIs for agents.', tier: 'cloud_browser' }],
  },
  Playwright: {
    separateSessions: true,
    group: 'Automation framework',
    tools: [
      { tool: 'Chromium headless', note: 'Default headless Chromium (chromium-headless-shell).', tier: 'automated_browser' },
      { tool: 'Chromium headed', note: 'Visible browser window.', tier: 'automated_browser' },
      { tool: 'Playwright MCP', note: 'Microsoft\'s Playwright MCP server.', tier: 'automated_browser' },
      { tool: 'Patchright / rebrowser', note: 'Playwright forks patched against CDP leaks.', tier: 'automated_browser' },
      { tool: 'Camoufox (Firefox)', note: 'Anti-detect Firefox build.', tier: 'automated_browser' },
    ],
  },
  Puppeteer: {
    separateSessions: true,
    group: 'Automation framework',
    tools: [
      { tool: 'Headless Chrome', note: 'Default Puppeteer.', tier: 'automated_browser' },
      { tool: 'puppeteer-extra stealth plugin', note: 'Patches common headless tells in JS.', tier: 'automated_browser' },
    ],
  },
  Selenium: {
    separateSessions: true,
    group: 'Automation framework',
    tools: [
      { tool: 'ChromeDriver', note: 'Classic WebDriver automation.', tier: 'automated_browser' },
      { tool: 'undetected-chromedriver', note: 'Patched ChromeDriver that hides cdc_ artifacts.', tier: 'automated_browser' },
    ],
  },
  Script: {
    separateSessions: true,
    group: 'Plain HTTP',
    tools: [
      { tool: 'curl', note: 'Command-line HTTP client.', tier: 'script' },
      { tool: 'wget', note: 'Command-line downloader.', tier: 'script' },
      { tool: 'Python requests', note: 'python-requests/x.y user agent.', tier: 'script' },
      { tool: 'Python httpx', note: 'httpx client.', tier: 'script' },
      { tool: 'Node fetch (undici)', note: 'Node\'s built-in fetch.', tier: 'script' },
      { tool: 'curl-impersonate', note: 'curl that mimics Chrome\'s TLS + HTTP/2 fingerprint.', tier: 'script' },
    ],
  },
  'Reader APIs': {
    separateSessions: true,
    group: 'Scraping service',
    tools: [
      { tool: 'Jina Reader (r.jina.ai)', note: 'URL-to-markdown proxy.', tier: 'fetcher' },
      { tool: 'Firecrawl', note: 'Scraping API used by many agents.', tier: 'fetcher' },
    ],
  },
}

/** Human first, then every other agent alphabetically (case-insensitive). */
export const KNOWN_AGENTS: KnownAgent[] = [
  HUMAN,
  ...Object.entries(AGENTS)
    .map(([agent, v]) => ({ agent, ...v }))
    .sort((a, b) => a.agent.localeCompare(b.agent, 'en', { sensitivity: 'base' })),
]

/** Case-insensitive lookup; returns undefined for custom agents. */
export function findAgent(name: string): KnownAgent | undefined {
  const n = name.trim().toLowerCase()
  if (!n) return undefined
  return KNOWN_AGENTS.find((a) => a.agent.toLowerCase() === n)
}

export function toolsFor(agent: string): ToolOption[] {
  return findAgent(agent)?.tools ?? []
}

/** Default tool to preselect when an agent is picked (only Human has one). */
export function defaultToolFor(agent: string): string {
  return findAgent(agent)?.agent === HUMAN_AGENT ? HUMAN_DEFAULT_TOOL : ''
}

/** Auto-generated subject name, e.g. "Grok Bot · WebFetch". */
export function subjectName(agent: string, tool: string): string {
  return [agent.trim(), tool.trim()].filter(Boolean).join(' · ')
}

export const COMBO_COUNT = KNOWN_AGENTS.reduce((n, a) => n + a.tools.length, 0)

/** Catalog entry for one agent + tool, if it is a known combo. */
export function findTool(agent: string | null | undefined, tool: string | null | undefined): ToolOption | undefined {
  const t = (tool ?? '').trim().toLowerCase()
  if (!t) return undefined
  return toolsFor(agent ?? '').find((o) => o.tool.toLowerCase() === t)
}

export interface PromptGroup<T> {
  /** stable key for React */
  key: string
  /** where to paste: the product's normal chat, or a named mode / app */
  where: string
  setup: string | null
  parts: T[]
}

/**
 * Splits a product's tools into the prompts a human has to paste. Tools the agent can reach from one
 * conversation share a multi-part prompt; a tool that lives in another mode or app gets its own.
 */
export function groupBySession<T extends { tool: string | null }>(agent: string, items: T[]): PromptGroup<T>[] {
  const known = findAgent(agent)
  const groups = new Map<string, PromptGroup<T>>()
  for (const item of items) {
    const opt = findTool(agent, item.tool)
    const own = known?.separateSessions ? item.tool || 'default' : opt?.session
    const key = own ?? ''
    const g = groups.get(key) ?? {
      key: key || 'default',
      where: known?.separateSessions ? item.tool || agent : own ?? `${agent || 'your agent'} (a normal new chat or session)`,
      setup: opt?.setup ?? null,
      parts: [],
    }
    g.parts.push(item)
    groups.set(key, g)
  }
  // the default session first, then the special modes
  return Array.from(groups.values()).sort((a, b) => Number(a.key !== 'default') - Number(b.key !== 'default'))
}
