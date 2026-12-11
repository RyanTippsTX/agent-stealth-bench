/**
 * Known agents and the web tools each one can use, shown as pickers while adding a test subject.
 * Users often don't know which tools their agent has, so each tool carries a one-line note.
 *
 * Shape: agent -> tools. `KNOWN_AGENTS` is ordered for display: Human (the baseline) first, then A–Z.
 */
export interface ToolOption {
  tool: string
  note: string
}
export interface KnownAgent {
  agent: string
  /** Vendor / category, shown as secondary text. */
  group: string
  tools: ToolOption[]
}

export const HUMAN_AGENT = 'Human'
export const HUMAN_DEFAULT_TOOL = 'Own browser'

const HUMAN: KnownAgent = {
  agent: HUMAN_AGENT,
  group: 'Baseline',
  tools: [
    { tool: HUMAN_DEFAULT_TOOL, note: 'Control run: you complete the task by hand. Every other subject is compared against this.' },
    { tool: 'Phone browser', note: 'Control run from your phone.' },
  ],
}

const AGENTS: Record<string, Omit<KnownAgent, 'agent'>> = {
  'Grok Bot': {
    group: 'xAI',
    tools: [
      { tool: 'WebFetch', note: 'Server-side HTTP fetch that returns page text. No JS, no clicking.' },
      { tool: 'WebSearch', note: 'Search API; may only reach the page through a search index or cache.' },
      { tool: 'curl / shell', note: 'Code-execution sandbox calling curl or Python requests.' },
      { tool: 'Computer-use Chrome browser', note: 'Grok driving its own Chrome instance by screenshots + mouse/keyboard.' },
    ],
  },
  ChatGPT: {
    group: 'OpenAI',
    tools: [
      { tool: 'Agent mode (cloud browser)', note: 'ChatGPT Agent operating a remote Chromium in OpenAI\'s cloud (the successor to Operator).' },
      { tool: 'Atlas browser agent mode', note: 'ChatGPT Atlas, OpenAI\'s desktop browser, acting in your local browser profile.' },
      { tool: 'Chrome extension', note: 'A ChatGPT browser extension acting inside your own Chrome.' },
      { tool: 'Search / browse (ChatGPT-User)', note: 'Plain fetch made on demand by ChatGPT when you paste a link.' },
    ],
  },
  'Codex CLI': {
    group: 'OpenAI',
    tools: [
      { tool: 'curl (shell)', note: 'Codex running curl in its sandbox.' },
      { tool: 'Playwright MCP', note: 'Codex with the Playwright MCP server attached.' },
    ],
  },
  Claude: {
    group: 'Anthropic',
    tools: [
      { tool: 'Claude in Chrome (extension)', note: 'Claude acting in your real Chrome profile via the official extension.' },
      { tool: 'web_fetch', note: 'Server-side fetch tool (Claude-User). Returns page text only.' },
      { tool: 'Computer use (reference container)', note: 'Claude controlling a Linux desktop + browser via screenshots.' },
    ],
  },
  'Claude Code': {
    group: 'Anthropic',
    tools: [
      { tool: 'WebFetch', note: 'Fetches the URL and summarizes it. No JS.' },
      { tool: 'curl (Bash)', note: 'Plain curl from your machine (residential IP!).' },
      { tool: 'Playwright MCP', note: 'Drives Chromium through the Playwright MCP server (headed by default).' },
      { tool: 'Chrome DevTools MCP', note: 'Drives Chrome over the DevTools protocol.' },
      { tool: 'Claude in Chrome', note: 'Claude Code using the Chrome extension bridge.' },
    ],
  },
  'Perplexity Comet': {
    group: 'Perplexity',
    tools: [
      { tool: 'Comet Assistant (agentic browsing)', note: 'Perplexity\'s Chromium-based browser acting on the page for you.' },
      { tool: 'Comet background assistant', note: 'Tasks run in a background/cloud browser.' },
    ],
  },
  Perplexity: {
    group: 'Perplexity',
    tools: [{ tool: 'Answer engine fetch (Perplexity-User)', note: 'Fetch made when you ask about a URL.' }],
  },
  Gemini: {
    group: 'Google',
    tools: [
      { tool: 'Gemini in Chrome (auto browse)', note: 'Gemini acting inside Chrome.' },
      { tool: 'Project Mariner / Agent Mode', note: 'Gemini agent operating cloud browsers.' },
      { tool: 'Computer Use API + Playwright', note: 'Developer API driving a Playwright browser.' },
      { tool: 'Gemini CLI web_fetch', note: 'CLI fetch tool. No JS.' },
      { tool: 'URL context tool', note: 'API tool that pulls page content server-side.' },
    ],
  },
  Copilot: {
    group: 'Microsoft',
    tools: [{ tool: 'Copilot Mode in Edge (Actions)', note: 'Copilot acting in Edge.' }],
  },
  Dia: { group: 'AI browser', tools: [{ tool: 'Built-in assistant', note: 'The Browser Company\'s AI browser.' }] },
  'Opera Neon': { group: 'AI browser', tools: [{ tool: 'Neon Do (agentic browsing)', note: 'Opera\'s agentic browser.' }] },
  Aside: { group: 'AI browser', tools: [{ tool: 'Browser agent', note: 'AI browser assistant.' }] },
  Foil: { group: 'AI browser', tools: [{ tool: 'Browser agent', note: 'AI browser agent.' }] },
  Genspark: { group: 'AI browser', tools: [{ tool: 'Genspark browser agent', note: 'Genspark\'s AI browser.' }] },
  OpenClaw: {
    group: 'Agent',
    tools: [
      { tool: 'browser tool (managed Chrome)', note: 'OpenClaw driving a Chrome profile it manages over CDP.' },
      { tool: 'web_fetch', note: 'Plain HTTP fetch + readability extraction.' },
      { tool: 'Chrome extension relay', note: 'OpenClaw controlling your own Chrome tab via its extension.' },
    ],
  },
  Manus: { group: 'Agent', tools: [{ tool: 'Cloud browser', note: 'Manus agent with its sandboxed cloud browser.' }] },
  'Amazon Nova Act': { group: 'Agent', tools: [{ tool: 'Nova Act SDK browser', note: 'Playwright-based browser agent SDK.' }] },
  'Browser Use': {
    group: 'Browser infrastructure',
    tools: [
      { tool: 'Open-source library (local Chromium)', note: 'Python agent driving Playwright/CDP Chromium.' },
      { tool: 'Browser Use Cloud', note: 'Hosted stealth browsers.' },
    ],
  },
  Browserbase: {
    group: 'Browser infrastructure',
    tools: [
      { tool: 'Stagehand', note: 'Stagehand SDK on Browserbase hosted Chrome.' },
      { tool: 'Stagehand + stealth / proxies', note: 'Browserbase advanced stealth mode with residential proxies.' },
      { tool: 'Browserbase MCP', note: 'MCP server exposing Browserbase sessions to any agent.' },
    ],
  },
  'Steel / Hyperbrowser / Kernel': {
    group: 'Browser infrastructure',
    tools: [{ tool: 'Hosted browser session', note: 'Cloud browser APIs for agents.' }],
  },
  Playwright: {
    group: 'Automation framework',
    tools: [
      { tool: 'Chromium headless', note: 'Default headless Chromium (chromium-headless-shell).' },
      { tool: 'Chromium headed', note: 'Visible browser window.' },
      { tool: 'Playwright MCP', note: 'Microsoft\'s Playwright MCP server.' },
      { tool: 'Patchright / rebrowser', note: 'Playwright forks patched against CDP leaks.' },
      { tool: 'Camoufox (Firefox)', note: 'Anti-detect Firefox build.' },
    ],
  },
  Puppeteer: {
    group: 'Automation framework',
    tools: [
      { tool: 'Headless Chrome', note: 'Default Puppeteer.' },
      { tool: 'puppeteer-extra stealth plugin', note: 'Patches common headless tells in JS.' },
    ],
  },
  Selenium: {
    group: 'Automation framework',
    tools: [
      { tool: 'ChromeDriver', note: 'Classic WebDriver automation.' },
      { tool: 'undetected-chromedriver', note: 'Patched ChromeDriver that hides cdc_ artifacts.' },
    ],
  },
  Script: {
    group: 'Plain HTTP',
    tools: [
      { tool: 'curl', note: 'Command-line HTTP client.' },
      { tool: 'wget', note: 'Command-line downloader.' },
      { tool: 'Python requests', note: 'python-requests/x.y user agent.' },
      { tool: 'Python httpx', note: 'httpx client.' },
      { tool: 'Node fetch (undici)', note: 'Node\'s built-in fetch.' },
      { tool: 'curl-impersonate', note: 'curl that mimics Chrome\'s TLS + HTTP/2 fingerprint.' },
    ],
  },
  'Reader APIs': {
    group: 'Scraping service',
    tools: [
      { tool: 'Jina Reader (r.jina.ai)', note: 'URL-to-markdown proxy.' },
      { tool: 'Firecrawl', note: 'Scraping API used by many agents.' },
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
