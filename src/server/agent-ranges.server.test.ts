import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RANGE_SOURCES } from '~/lib/agent-ranges'

// The Postgres client is mocked as the agent_ip_lists table: a read returns `table`, a write changes it.
interface Row {
  source: string
  body: string | null
  fetched_at: string | null
  attempted_at: string | null
}
const table = new Map<string, Row>()
const writes: Array<{ source: string; stored: boolean }> = []
let readFails = false

vi.mock('./sql.server', () => ({
  getSql: () => async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join('?')
    if (text.startsWith('select')) {
      if (readFails) throw new Error('relation "public.agent_ip_lists" does not exist')
      return Array.from(table.values())
    }
    const source = String(values[0])
    const stored = text.includes('(source, body,')
    writes.push({ source, stored })
    const now = new Date().toISOString()
    const prev = table.get(source)
    table.set(source, stored ? { source, body: String(values[1]), fetched_at: now, attempted_at: now } : { source, body: prev?.body ?? null, fetched_at: prev?.fetched_at ?? null, attempted_at: now })
    return []
  },
  withTimeout: <T,>(p: Promise<T>) => p,
}))

const { agentNetworkFor, clearAgentRangeMemory } = await import('./agent-ranges.server')

const AGENT_IP = '34.27.226.157'
const SAIL = `[[prefix_sets]]
name = "agentic-browser-use"
ipv4_prefixes = ["${AGENT_IP}"]

[[services]]
name = "Claude-Agent"
prefix_sets = ["agentic-browser-use"]
`
const list = (prefix: string) => JSON.stringify({ creationTime: '2026-12-22T00:00:00', prefixes: [{ ipv4Prefix: prefix }] })
/** What each source serves: the Anthropic file, and a different /24 per JSON source. */
const served = (url: string) => {
  const i = RANGE_SOURCES.findIndex((s) => s.url === url)
  return RANGE_SOURCES[i].format === 'sail' ? SAIL : list(`198.51.${i}.0/24`)
}
const DAY = 24 * 60 * 60 * 1000
const ago = (ms: number) => new Date(Date.now() - ms).toISOString()

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  clearAgentRangeMemory()
  table.clear()
  writes.length = 0
  readFails = false
  fetchMock = vi.fn(async (url: string) => new Response(served(url)))
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('agentNetworkFor', () => {
  it('does not look up a missing or private address', async () => {
    expect(await agentNetworkFor(null)).toBeNull()
    expect(await agentNetworkFor('127.0.0.1')).toBeNull()
    expect(await agentNetworkFor('192.168.1.20')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('downloads every list once, stores them, and names the agent', async () => {
    const res = await agentNetworkFor(AGENT_IP)
    expect(fetchMock).toHaveBeenCalledTimes(RANGE_SOURCES.length)
    expect(writes.filter((w) => w.stored)).toHaveLength(RANGE_SOURCES.length)
    expect(res).toMatchObject({ checked: RANGE_SOURCES.length, missing: [], matches: [{ operator: 'Anthropic', service: 'Claude-Agent', kind: 'agent' }] })
    // the second request is answered from memory
    expect((await agentNetworkFor('73.1.2.3'))?.matches).toEqual([])
    expect(fetchMock).toHaveBeenCalledTimes(RANGE_SOURCES.length)
  })

  it('uses stored copies under a month old without downloading', async () => {
    for (const s of RANGE_SOURCES) table.set(s.id, { source: s.id, body: served(s.url), fetched_at: ago(29 * DAY), attempted_at: ago(29 * DAY) })
    const res = await agentNetworkFor(AGENT_IP)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(res?.matches).toHaveLength(1)
    expect(res?.oldest?.slice(0, 10)).toBe(ago(29 * DAY).slice(0, 10))
  })

  it('downloads a copy over a month old again', async () => {
    for (const s of RANGE_SOURCES) table.set(s.id, { source: s.id, body: served(s.url), fetched_at: ago(2 * DAY), attempted_at: ago(2 * DAY) })
    table.set('anthropic', { source: 'anthropic', body: SAIL.replace(AGENT_IP, '203.0.113.9'), fetched_at: ago(31 * DAY), attempted_at: ago(31 * DAY) })
    const res = await agentNetworkFor(AGENT_IP)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(res?.matches).toHaveLength(1)
    expect(table.get('anthropic')!.body).toContain(AGENT_IP)
  })

  it('keeps an old copy when the download fails, and waits an hour before trying again', async () => {
    for (const s of RANGE_SOURCES) table.set(s.id, { source: s.id, body: served(s.url), fetched_at: ago(40 * DAY), attempted_at: ago(40 * DAY) })
    fetchMock.mockImplementation(async () => new Response('nope', { status: 503 }))
    const res = await agentNetworkFor(AGENT_IP)
    expect(res).toMatchObject({ checked: RANGE_SOURCES.length, missing: [] })
    expect(res?.matches).toHaveLength(1)
    expect(res?.oldest?.slice(0, 10)).toBe(ago(40 * DAY).slice(0, 10))
    expect(writes.every((w) => !w.stored)).toBe(true)
    // a fresh server instance within the hour reads the same rows and does not download
    clearAgentRangeMemory()
    fetchMock.mockClear()
    expect((await agentNetworkFor(AGENT_IP))?.matches).toHaveLength(1)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reports a source with no copy as missing', async () => {
    fetchMock.mockImplementation(async (url: string) => (url.includes('claude.com') ? new Response('nope', { status: 500 }) : new Response(served(url))))
    const res = await agentNetworkFor(AGENT_IP)
    expect(res).toMatchObject({ checked: RANGE_SOURCES.length - 1, missing: ['anthropic'], matches: [] })
  })

  it('does not store a page that is not the list', async () => {
    fetchMock.mockImplementation(async (url: string) => new Response(url.includes('claude.com') ? '<!doctype html><html></html>' : served(url)))
    const res = await agentNetworkFor(AGENT_IP)
    expect(res?.missing).toEqual(['anthropic'])
    expect(table.get('anthropic')?.body ?? null).toBeNull()
  })

  it('works from memory alone when the table does not exist', async () => {
    readFails = true
    const res = await agentNetworkFor(AGENT_IP)
    expect(res).toMatchObject({ checked: RANGE_SOURCES.length, matches: [{ service: 'Claude-Agent' }] })
  })

  it('says nothing was checked when no list can be had', async () => {
    readFails = true
    fetchMock.mockImplementation(async () => {
      throw new Error('network down')
    })
    expect(await agentNetworkFor(AGENT_IP)).toEqual({ checked: 0, missing: RANGE_SOURCES.map((s) => s.id), oldest: null, matches: [] })
  })
})
