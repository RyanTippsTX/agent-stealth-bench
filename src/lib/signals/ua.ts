export const BOT_UA_KEYWORDS = [
  'bot', 'crawler', 'spider', 'crawl', 'slurp', 'GPTBot', 'ChatGPT-User', 'OAI-SearchBot', 'ChatGPT Agent',
  'Claude-User', 'ClaudeBot', 'Claude-Web', 'Claude-SearchBot', 'anthropic-ai', 'PerplexityBot', 'Perplexity-User',
  'Google-Extended', 'Google-CloudVertexBot', 'GoogleOther', 'Gemini', 'Grok', 'xAI', 'Bytespider', 'Amazonbot',
  'Applebot', 'meta-externalagent', 'cohere-ai', 'MistralAI', 'DuckAssistBot', 'YouBot', 'Diffbot', 'CCBot',
  // (HeadlessChrome is checked separately by the ua_headless signal)
  'PhantomJS', 'Selenium', 'Puppeteer', 'Playwright', 'python-requests',
  'python-urllib', 'python-httpx', 'aiohttp', 'httpx', 'curl', 'wget', 'node-fetch', 'undici', 'axios',
  'Go-http-client', 'okhttp', 'Java/', 'Apache-HttpClient', 'libwww', 'lwp-trivial', 'Scrapy', 'HTTPie',
  'Firecrawl', 'Jina', 'got (', 'Deno/', 'Bun/', 'reqwest', 'Dart/', 'Ruby', 'PostmanRuntime', 'insomnia',
]

export function matchBotKeywords(ua: string): string[] {
  const lower = ua.toLowerCase()
  return BOT_UA_KEYWORDS.filter((k) => {
    const kl = k.toLowerCase()
    if (kl === 'bot') return /(^|[^a-z])bot([^a-z]|$)|[a-z]bot\b/i.test(ua) && !/cubot/i.test(ua)
    return lower.includes(kl)
  })
}

export interface UaInfo {
  raw: string
  family: 'chrome' | 'edge' | 'firefox' | 'safari' | 'opera' | 'other' | 'none'
  chromium: boolean
  os: 'windows' | 'mac' | 'linux' | 'android' | 'ios' | 'chromeos' | 'other'
  mobile: boolean
  majorVersion: number | null
  looksLikeBrowser: boolean
}

export function parseUa(ua: string | null | undefined): UaInfo {
  const raw = ua ?? ''
  let family: UaInfo['family'] = raw ? 'other' : 'none'
  let major: number | null = null
  const m = (re: RegExp) => {
    const r = raw.match(re)
    return r ? parseInt(r[1], 10) : null
  }
  if (/Edg\//.test(raw)) { family = 'edge'; major = m(/Edg\/(\d+)/) }
  else if (/OPR\//.test(raw)) { family = 'opera'; major = m(/OPR\/(\d+)/) }
  else if (/(Chrome|CriOS|HeadlessChrome)\/\d+/.test(raw)) { family = 'chrome'; major = m(/(?:Chrome|CriOS|HeadlessChrome)\/(\d+)/) }
  else if (/(Firefox|FxiOS)\/\d+/.test(raw)) { family = 'firefox'; major = m(/(?:Firefox|FxiOS)\/(\d+)/) }
  else if (/Version\/\d+.*Safari\//.test(raw)) { family = 'safari'; major = m(/Version\/(\d+)/) }
  const chromium = /(Chrome|Chromium|CriOS|HeadlessChrome)\//.test(raw) && !/CriOS/.test(raw)
  let os: UaInfo['os'] = 'other'
  if (/Windows NT/.test(raw)) os = 'windows'
  else if (/iPhone|iPad|iPod/.test(raw)) os = 'ios'
  else if (/Android/.test(raw)) os = 'android'
  else if (/CrOS/.test(raw)) os = 'chromeos'
  else if (/Mac OS X|Macintosh/.test(raw)) os = 'mac'
  else if (/Linux|X11/.test(raw)) os = 'linux'
  const mobile = /Mobi|Android.*Mobile|iPhone|iPod/.test(raw)
  const looksLikeBrowser = /^Mozilla\/5\.0 \(/.test(raw) && family !== 'other' && family !== 'none'
  return { raw, family, chromium, os, mobile, majorVersion: major, looksLikeBrowser }
}

/** Map a navigator.platform / userAgentData.platform / sec-ch-ua-platform value to an OS bucket. */
export function platformToOs(p: string | null | undefined): UaInfo['os'] | null {
  if (!p) return null
  const v = p.replace(/"/g, '').toLowerCase()
  if (v.startsWith('win')) return 'windows'
  if (v.startsWith('mac') || v === 'macos') return 'mac'
  if (v.includes('android')) return 'android'
  if (v.includes('iphone') || v.includes('ipad') || v === 'ios') return 'ios'
  if (v.includes('cros') || v.includes('chrome os') || v === 'chromeos') return 'chromeos'
  if (v.includes('linux')) return 'linux'
  return 'other'
}
