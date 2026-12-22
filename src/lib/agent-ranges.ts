/**
 * The address lists AI vendors publish for their own agents, fetchers and crawlers, and the matching of
 * one address against them. A site can do this lookup for any visitor, however human the browser looks.
 *
 * Every source below was fetched and read on 2026-12-22. Two formats are in use:
 *  - `prefixes`: the JSON shape Google started and most vendors copied,
 *    `{ "creationTime": "...", "prefixes": [{ "ipv4Prefix": "1.2.3.0/24" }, { "ipv6Prefix": "..." }] }`.
 *    One file is one service.
 *  - `sail`: a TOML file at /.well-known/sail (draft-kelley-webbotauth-sail-00), which names several
 *    services and the prefix sets each one uses.
 *
 * What is not here: OpenAI's agent browser publishes no addresses (it signs its requests instead, see
 * the web_bot_auth signal), and hosted browser services publish none either. An agent that runs in the
 * user's own browser has the user's address and matches nothing.
 */
import { inPrefix } from './ip'

/** What the service does with the pages it requests. */
export type AgentServiceKind = 'agent' | 'user' | 'search' | 'crawler' | 'other'

export const KIND_LABEL: Record<AgentServiceKind, string> = {
  agent: 'a browser the vendor hosts for its agent',
  user: 'pages fetched when a user asks',
  search: 'search indexing',
  crawler: 'crawling for training data',
  other: 'another published service',
}

export interface RangeSource {
  id: string
  operator: string
  url: string
  format: 'prefixes' | 'sail'
  /** `prefixes` files: the one service the file covers */
  service?: string
  kind?: AgentServiceKind
  /** `sail` files: the kind of each service the file names; a service not listed here is skipped */
  services?: Record<string, AgentServiceKind>
}

export const RANGE_SOURCES: RangeSource[] = [
  {
    id: 'anthropic',
    operator: 'Anthropic',
    url: 'https://claude.com/.well-known/sail',
    format: 'sail',
    services: { 'Claude-Agent': 'agent', 'Claude-User': 'user', 'Claude-SearchBot': 'search', ClaudeBot: 'crawler' },
  },
  { id: 'openai-user', operator: 'OpenAI', url: 'https://openai.com/chatgpt-user.json', format: 'prefixes', service: 'ChatGPT-User', kind: 'user' },
  { id: 'openai-search', operator: 'OpenAI', url: 'https://openai.com/searchbot.json', format: 'prefixes', service: 'OAI-SearchBot', kind: 'search' },
  { id: 'openai-gptbot', operator: 'OpenAI', url: 'https://openai.com/gptbot.json', format: 'prefixes', service: 'GPTBot', kind: 'crawler' },
  {
    id: 'google-agent',
    operator: 'Google',
    url: 'https://developers.google.com/static/crawling/ipranges/user-triggered-agents.json',
    format: 'prefixes',
    service: 'Google-Agent',
    kind: 'agent',
  },
  {
    id: 'google-fetchers',
    operator: 'Google',
    url: 'https://developers.google.com/static/crawling/ipranges/user-triggered-fetchers-google.json',
    format: 'prefixes',
    service: 'a user-triggered fetcher',
    kind: 'user',
  },
  { id: 'perplexity-user', operator: 'Perplexity', url: 'https://www.perplexity.ai/perplexity-user.json', format: 'prefixes', service: 'Perplexity-User', kind: 'user' },
  { id: 'perplexity-bot', operator: 'Perplexity', url: 'https://www.perplexity.ai/perplexitybot.json', format: 'prefixes', service: 'PerplexityBot', kind: 'search' },
  { id: 'mistral-user', operator: 'Mistral', url: 'https://mistral.ai/mistralai-user-ips.json', format: 'prefixes', service: 'MistralAI-User', kind: 'user' },
  { id: 'duckduckgo-assist', operator: 'DuckDuckGo', url: 'https://duckduckgo.com/duckassistbot.json', format: 'prefixes', service: 'DuckAssistBot', kind: 'user' },
]

/** One service's prefixes, as read from a source file. */
export interface RangeEntry {
  operator: string
  service: string
  kind: AgentServiceKind
  prefixes: string[]
}

/** A published service whose addresses include the visitor's. */
export interface AgentMatch {
  operator: string
  service: string
  kind: AgentServiceKind
  prefix: string
}

/** What the check against the published lists found for one request. Stored with the page request. */
export interface AgentNetwork {
  /** how many of the lists were available to check */
  checked: number
  /** ids of the lists that could not be loaded and had no earlier copy */
  missing: string[]
  /** when the oldest list copy used was downloaded */
  oldest: string | null
  matches: AgentMatch[]
}

// ---- parsing ---------------------------------------------------------------------------------------

const PREFIX_RE = /^[0-9a-f:.]{2,45}(\/\d{1,3})?$/i

/** The Google-style JSON list. Throws when the body is not that shape or names no prefix. */
export function parsePrefixesJson(body: string): string[] {
  const j = JSON.parse(body) as { prefixes?: unknown }
  if (!j || !Array.isArray(j.prefixes)) throw new Error('no prefixes array')
  const out: string[] = []
  for (const p of j.prefixes as Array<Record<string, unknown>>) {
    const v = p?.ipv4Prefix ?? p?.ipv6Prefix
    if (typeof v === 'string' && PREFIX_RE.test(v)) out.push(v)
  }
  if (!out.length) throw new Error('no usable prefixes')
  return out
}

/**
 * The parts of a SAIL file this needs: each `[[services]]` table with the prefixes of the sets it names.
 * It reads the subset of TOML these files use (array tables, string values, arrays of strings that may
 * span lines, `#` comments) and nothing more.
 */
export function parseSail(body: string): { service: string; prefixes: string[] }[] {
  type Table = { kind: string; fields: Record<string, string | string[]> }
  const tables: Table[] = []
  let table: Table | null = null
  let open: { key: string; items: string[] } | null = null
  const strings = (s: string) => Array.from(s.matchAll(/"([^"]*)"/g), (m) => m[1])
  for (const raw of body.split(/\r?\n/)) {
    // none of the values contain '#', so everything after one is a comment
    const line = raw.replace(/#.*$/, '').trim()
    if (!line) continue
    if (open) {
      open.items.push(...strings(line))
      if (line.includes(']')) {
        table!.fields[open.key] = open.items
        open = null
      }
      continue
    }
    const header = /^\[\[([\w-]+)\]\]$/.exec(line)
    if (header) {
      table = { kind: header[1], fields: {} }
      tables.push(table)
      continue
    }
    const kv = /^([\w-]+)\s*=\s*(.*)$/.exec(line)
    if (!kv || !table) continue
    const [, key, value] = kv
    if (value.startsWith('[')) {
      if (value.includes(']')) table.fields[key] = strings(value)
      else open = { key, items: strings(value) }
    } else if (value.startsWith('"')) table.fields[key] = strings(value)[0] ?? ''
  }
  const list = (v: string | string[] | undefined) => (Array.isArray(v) ? v : [])
  const sets = new Map<string, string[]>()
  for (const t of tables) {
    if (t.kind !== 'prefix_sets' || typeof t.fields.name !== 'string') continue
    sets.set(t.fields.name, [...list(t.fields.ipv4_prefixes), ...list(t.fields.ipv6_prefixes)].filter((p) => PREFIX_RE.test(p)))
  }
  const out: { service: string; prefixes: string[] }[] = []
  for (const t of tables) {
    if (t.kind !== 'services' || typeof t.fields.name !== 'string') continue
    out.push({ service: t.fields.name, prefixes: list(t.fields.prefix_sets).flatMap((s) => sets.get(s) ?? []) })
  }
  if (!out.length) throw new Error('no services')
  return out
}

/** A source file's body as the services it lists. Throws when the body is not what the source should serve. */
export function parseSource(src: RangeSource, body: string): RangeEntry[] {
  if (src.format === 'prefixes') return [{ operator: src.operator, service: src.service ?? src.id, kind: src.kind ?? 'other', prefixes: parsePrefixesJson(body) }]
  const entries = parseSail(body)
    .filter((s) => src.services?.[s.service] && s.prefixes.length)
    .map((s) => ({ operator: src.operator, service: s.service, kind: src.services![s.service], prefixes: s.prefixes }))
  if (!entries.length) throw new Error('none of the expected services')
  return entries
}

// ---- matching --------------------------------------------------------------------------------------

/** Every listed service whose addresses include `ip`. */
export function matchEntries(ip: string, entries: RangeEntry[]): AgentMatch[] {
  const out: AgentMatch[] = []
  for (const e of entries) {
    const prefix = e.prefixes.find((p) => inPrefix(ip, p))
    if (prefix) out.push({ operator: e.operator, service: e.service, kind: e.kind, prefix })
  }
  return out
}

/** "Anthropic's Claude-Agent (a browser the vendor hosts for its agent)"; several services of one vendor are joined. */
export function describeMatches(matches: AgentMatch[]): string {
  const byOperator = new Map<string, AgentMatch[]>()
  for (const m of matches) byOperator.set(m.operator, [...(byOperator.get(m.operator) ?? []), m])
  return Array.from(byOperator, ([operator, ms]) => {
    const names = ms.map((m) => m.service)
    const what = ms.length === 1 ? ` (${KIND_LABEL[ms[0].kind]})` : ''
    return `${operator}'s ${names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}` : names[0]}${what}`
  }).join('; ')
}
