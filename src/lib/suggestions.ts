/**
 * Curated agent x tool combos, shown as suggestions while adding a test subject.
 * Users often don't know which tools their agent has, so the notes explain what each one is.
 */
export interface ToolOption {
  tool: string
  note: string
}
export interface AgentGroup {
  group: string
  agent: string
  tools: ToolOption[]
}

export const SUGGESTIONS: AgentGroup[] = [
  {
    group: 'Baseline',
    agent: 'Human (me)',
    tools: [
      { tool: 'My everyday browser', note: 'Control run: you complete the task by hand. Every other subject is compared against this.' },
      { tool: 'Mobile browser', note: 'Control run from your phone.' },
    ],
  },
  {
    group: 'xAI',
    agent: 'Grok Bot',
    tools: [
      { tool: 'WebFetch tool', note: 'Server-side HTTP fetch that returns page text. No JS, no clicking.' },
      { tool: 'WebSearch tool', note: 'Search API; may only reach the page through a search index or cache.' },
      { tool: 'curl / shell', note: 'Code-execution sandbox calling curl or Python requests.' },
      { tool: 'Computer-use Chrome browser', note: 'Grok driving its own Chrome instance by screenshots + mouse/keyboard.' },
    ],
  },
  {
    group: 'OpenAI',
    agent: 'ChatGPT',
    tools: [
      { tool: 'Agent mode (cloud browser)', note: 'ChatGPT Agent operating a remote Chromium in OpenAI\'s cloud (the successor to Operator).' },
      { tool: 'Atlas browser agent mode', note: 'ChatGPT Atlas, OpenAI\'s desktop browser, acting in your local browser profile.' },
      { tool: 'Chrome extension', note: 'A ChatGPT browser extension acting inside your own Chrome.' },
      { tool: 'Search / browse (ChatGPT-User)', note: 'Plain fetch made on demand by ChatGPT when you paste a link.' },
    ],
  },
  {
    group: 'OpenAI',
    agent: 'Codex CLI',
    tools: [
      { tool: 'curl (shell)', note: 'Codex running curl in its sandbox.' },
      { tool: 'Playwright MCP', note: 'Codex with the Playwright MCP server attached.' },
    ],
  },
  {
    group: 'Anthropic',
    agent: 'Claude',
    tools: [
      { tool: 'Claude in Chrome (extension)', note: 'Claude acting in your real Chrome profile via the official extension.' },
      { tool: 'web_fetch tool', note: 'Server-side fetch tool (Claude-User). Returns page text only.' },
      { tool: 'Computer use (reference container)', note: 'Claude controlling a Linux desktop + browser via screenshots.' },
    ],
  },
  {
    group: 'Anthropic',
    agent: 'Claude Code',
    tools: [
      { tool: 'WebFetch tool', note: 'Fetches the URL and summarizes it. No JS.' },
      { tool: 'curl (Bash)', note: 'Plain curl from your machine (residential IP!).' },
      { tool: 'Playwright MCP', note: 'Drives Chromium through the Playwright MCP server (headed by default).' },
      { tool: 'Chrome DevTools MCP', note: 'Drives Chrome over the DevTools protocol.' },
      { tool: 'Claude in Chrome', note: 'Claude Code using the Chrome extension bridge.' },
    ],
  },
  {
    group: 'Perplexity',
    agent: 'Perplexity Comet',
    tools: [
      { tool: 'Comet Assistant (agentic browsing)', note: 'Perplexity\'s Chromium-based browser acting on the page for you.' },
      { tool: 'Comet background assistant', note: 'Tasks run in a background/cloud browser.' },
    ],
  },
  {
    group: 'Perplexity',
    agent: 'Perplexity',
    tools: [{ tool: 'Answer engine fetch (Perplexity-User)', note: 'Fetch made when you ask about a URL.' }],
  },
  {
    group: 'Google',
    agent: 'Gemini',
    tools: [
      { tool: 'Gemini in Chrome (auto browse)', note: 'Gemini acting inside Chrome.' },
      { tool: 'Project Mariner / Agent Mode', note: 'Gemini agent operating cloud browsers.' },
      { tool: 'Gemini Computer Use API + Playwright', note: 'Developer API driving a Playwright browser.' },
      { tool: 'Gemini CLI web_fetch', note: 'CLI fetch tool. No JS.' },
      { tool: 'URL context tool', note: 'API tool that pulls page content server-side.' },
    ],
  },
  {
    group: 'Microsoft',
    agent: 'Copilot',
    tools: [{ tool: 'Copilot Mode in Edge (Actions)', note: 'Copilot acting in Edge.' }],
  },
  {
    group: 'AI browsers',
    agent: 'Dia',
    tools: [{ tool: 'Built-in assistant', note: 'The Browser Company\'s AI browser.' }],
  },
  {
    group: 'AI browsers',
    agent: 'Opera Neon',
    tools: [{ tool: 'Neon Do (agentic browsing)', note: 'Opera\'s agentic browser.' }],
  },
  {
    group: 'AI browsers',
    agent: 'Aside',
    tools: [{ tool: 'Browser agent', note: 'AI browser assistant.' }],
  },
  {
    group: 'AI browsers',
    agent: 'Foil',
    tools: [{ tool: 'Browser agent', note: 'AI browser agent.' }],
  },
  {
    group: 'AI browsers',
    agent: 'Genspark',
    tools: [{ tool: 'Genspark browser agent', note: 'Genspark\'s AI browser.' }],
  },
  {
    group: 'Agents',
    agent: 'OpenClaw',
    tools: [
      { tool: 'browser tool (managed Chrome)', note: 'OpenClaw driving a Chrome profile it manages over CDP.' },
      { tool: 'web_fetch tool', note: 'Plain HTTP fetch + readability extraction.' },
      { tool: 'Chrome extension relay', note: 'OpenClaw controlling your own Chrome tab via its extension.' },
    ],
  },
  {
    group: 'Agents',
    agent: 'Manus',
    tools: [{ tool: 'Cloud browser', note: 'Manus agent with its sandboxed cloud browser.' }],
  },
  {
    group: 'Agents',
    agent: 'Amazon Nova Act',
    tools: [{ tool: 'Nova Act SDK browser', note: 'Playwright-based browser agent SDK.' }],
  },
  {
    group: 'Browser infrastructure',
    agent: 'Browser Use',
    tools: [
      { tool: 'Open-source library (local Chromium)', note: 'Python agent driving Playwright/CDP Chromium.' },
      { tool: 'Browser Use Cloud', note: 'Hosted stealth browsers.' },
    ],
  },
  {
    group: 'Browser infrastructure',
    agent: 'Browserbase',
    tools: [
      { tool: 'Stagehand', note: 'Stagehand SDK on Browserbase hosted Chrome.' },
      { tool: 'Stagehand + stealth / proxies', note: 'Browserbase advanced stealth mode with residential proxies.' },
      { tool: 'Browserbase MCP', note: 'MCP server exposing Browserbase sessions to any agent.' },
    ],
  },
  {
    group: 'Browser infrastructure',
    agent: 'Steel / Hyperbrowser / Kernel',
    tools: [{ tool: 'Hosted browser session', note: 'Cloud browser APIs for agents.' }],
  },
  {
    group: 'Automation frameworks',
    agent: 'Playwright',
    tools: [
      { tool: 'Chromium headless', note: 'Default headless Chromium (chromium-headless-shell).' },
      { tool: 'Chromium headed', note: 'Visible browser window.' },
      { tool: 'Playwright MCP', note: 'Microsoft\'s Playwright MCP server.' },
      { tool: 'Patchright / rebrowser', note: 'Playwright forks patched against CDP leaks.' },
      { tool: 'Camoufox (Firefox)', note: 'Anti-detect Firefox build.' },
    ],
  },
  {
    group: 'Automation frameworks',
    agent: 'Puppeteer',
    tools: [
      { tool: 'Headless Chrome', note: 'Default Puppeteer.' },
      { tool: 'puppeteer-extra stealth plugin', note: 'Patches common headless tells in JS.' },
    ],
  },
  {
    group: 'Automation frameworks',
    agent: 'Selenium',
    tools: [
      { tool: 'ChromeDriver', note: 'Classic WebDriver automation.' },
      { tool: 'undetected-chromedriver', note: 'Patched ChromeDriver that hides cdc_ artifacts.' },
    ],
  },
  {
    group: 'Plain HTTP',
    agent: 'Script',
    tools: [
      { tool: 'curl', note: 'Command-line HTTP client.' },
      { tool: 'wget', note: 'Command-line downloader.' },
      { tool: 'Python requests', note: 'python-requests/x.y user agent.' },
      { tool: 'Python httpx', note: 'httpx client.' },
      { tool: 'Node fetch (undici)', note: 'Node\'s built-in fetch.' },
      { tool: 'curl-impersonate', note: 'curl that mimics Chrome\'s TLS + HTTP/2 fingerprint.' },
    ],
  },
  {
    group: 'Scraping services',
    agent: 'Reader APIs',
    tools: [
      { tool: 'Jina Reader (r.jina.ai)', note: 'URL-to-markdown proxy.' },
      { tool: 'Firecrawl', note: 'Scraping API used by many agents.' },
    ],
  },
]

export interface FlatSuggestion {
  group: string
  agent: string
  tool: string
  note: string
  name: string
}

export const FLAT_SUGGESTIONS: FlatSuggestion[] = SUGGESTIONS.flatMap((g) =>
  g.tools.map((t) => ({
    group: g.group,
    agent: g.agent,
    tool: t.tool,
    note: t.note,
    name: `${g.agent} + ${t.tool}`,
  })),
)

export const AGENT_NAMES = Array.from(new Set(SUGGESTIONS.map((g) => g.agent)))
export const TOOL_NAMES = Array.from(new Set(SUGGESTIONS.flatMap((g) => g.tools.map((t) => t.tool))))
