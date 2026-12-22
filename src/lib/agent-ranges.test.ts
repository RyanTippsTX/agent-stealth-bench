import { describe, expect, it } from 'vitest'
import { RANGE_SOURCES, describeMatches, matchEntries, parsePrefixesJson, parseSail, parseSource, type RangeEntry } from './agent-ranges'
import { inPrefix, ipFamily, isPublicIp, parseIp, sameAddress } from './ip'

// The shape of https://claude.com/.well-known/sail as served on 2026-12-22, shortened.
const SAIL = `schema        = "draft-kelley-webbotauth-sail-00"
modified      = 2026-12-21T04:28:58Z
expires_after = 3600  # seconds

[[prefix_sets]]
name          = "agentic-browser-use"
# \`exclusive=true\` means that all traffic from these ranges will be documented in this file.
exclusive     = true
ipv4_prefixes = [
  "34.27.226.157",
  "153.61.208.16",
]
ipv6_prefixes = [
]

[[prefix_sets]]
name          = "crawling"
exclusive     = false
ipv4_prefixes = [
  "34.152.124.140",
  "216.73.216.0/22",
]
ipv6_prefixes = [
]

[[prefix_sets]]
name          = "crawling-web-fetch"
exclusive     = false
ipv4_prefixes = [
  "153.61.208.192/27",
]
ipv6_prefixes = [
]

[[services]]
name        = "Claude-Agent"
# \`exhaustive=true\` means that all egress traffic from this service will originate from the prefixes listed in this section.
exhaustive  = true
prefix_sets = ["agentic-browser-use"]

[[services]]
name        = "Claude-User"
exhaustive  = false
prefix_sets = ["crawling","crawling-web-fetch"]

[[services]]
name        = "ClaudeBot"
exhaustive  = false
prefix_sets = ["crawling"]
`

// The single-line form https://openai.com/.well-known/sail used on the same day.
const SAIL_ONE_LINE = `modified = 2026-12-20T08:33:16.056566+00:00
schema = "draft-kelley-webbotauth-sail-00"

[[prefix_sets]]
name = "connectors"
ipv4_prefixes = ["100.31.168.162/32", "104.192.219.204/30"]

[[services]]
name = "openai-mcp"
prefix_sets = ["connectors"]
`

describe('parseIp and inPrefix', () => {
  it('reads IPv4, IPv6 and IPv4-mapped addresses', () => {
    expect(parseIp('1.2.3.4')).toEqual({ bits: 32, value: 0x01020304n })
    expect(parseIp('::1')).toEqual({ bits: 128, value: 1n })
    expect(parseIp('2001:db8::1')?.bits).toBe(128)
    expect(parseIp('::ffff:1.2.3.4')).toEqual({ bits: 32, value: 0x01020304n })
  })

  it('rejects what is not an address', () => {
    for (const bad of ['', 'abc', '1.2.3', '256.1.1.1', '1.2.3.4.5', ':::', '2001:db8::1::2', '12345::', 'g::1']) expect(parseIp(bad)).toBeNull()
  })

  it('matches by prefix length, and a bare address only itself', () => {
    expect(inPrefix('216.73.217.9', '216.73.216.0/22')).toBe(true)
    expect(inPrefix('216.73.220.1', '216.73.216.0/22')).toBe(false)
    expect(inPrefix('34.27.226.157', '34.27.226.157')).toBe(true)
    expect(inPrefix('34.27.226.158', '34.27.226.157')).toBe(false)
    expect(inPrefix('2001:4860:c::1f', '2001:4860:c::10/124')).toBe(true)
    expect(inPrefix('2001:4860:c::2f', '2001:4860:c::10/124')).toBe(false)
    expect(inPrefix('1.2.3.4', '0.0.0.0/0')).toBe(true)
  })

  it('never matches across address families or on a malformed prefix', () => {
    expect(inPrefix('1.2.3.4', '::/0')).toBe(false)
    expect(inPrefix('::1', '0.0.0.0/0')).toBe(false)
    expect(inPrefix('1.2.3.4', '1.2.3.0/40')).toBe(false)
    expect(inPrefix('1.2.3.4', 'nonsense/8')).toBe(false)
  })
})

describe('isPublicIp, sameAddress and ipFamily', () => {
  it('tells public addresses from local ones', () => {
    for (const ip of ['8.8.8.8', '73.1.2.3', '172.32.0.1', '2001:4860:4860::8888']) expect(isPublicIp(ip)).toBe(true)
    for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.0.9', '172.16.5.5', '172.31.255.255', '169.254.1.1', '100.64.0.1', '::1', 'fe80::1', 'fd12::1', '::ffff:127.0.0.1', 'localhost', ''])
      expect(isPublicIp(ip)).toBe(false)
  })

  it('compares IPv4 exactly and IPv6 by /64', () => {
    expect(sameAddress('73.1.2.3', '73.1.2.3')).toBe(true)
    expect(sameAddress('73.1.2.3', '73.1.2.4')).toBe(false)
    expect(sameAddress('2601:1:2:3:aaaa::1', '2601:1:2:3:bbbb::2')).toBe(true)
    expect(sameAddress('2601:1:2:3::1', '2601:1:2:4::1')).toBe(false)
    expect(sameAddress('73.1.2.3', '::ffff:73.1.2.3')).toBe(true)
    expect(sameAddress('73.1.2.3', '2601::1')).toBe(false)
    expect(sameAddress('x', 'x')).toBe(false)
  })

  it('names the family', () => {
    expect([ipFamily('1.2.3.4'), ipFamily('2601::1'), ipFamily('nope')]).toEqual([4, 6, null])
  })
})

describe('parsePrefixesJson', () => {
  it('reads both prefix keys', () => {
    const body = JSON.stringify({ creationTime: 'x', prefixes: [{ ipv4Prefix: '20.0.0.0/24' }, { ipv6Prefix: '2404:f340::/64' }, { other: 1 }] })
    expect(parsePrefixesJson(body)).toEqual(['20.0.0.0/24', '2404:f340::/64'])
  })

  it('throws on a page that is not the list', () => {
    expect(() => parsePrefixesJson('<!doctype html><html></html>')).toThrow()
    expect(() => parsePrefixesJson('{"prefixes":[]}')).toThrow()
    expect(() => parsePrefixesJson('{"error":"nope"}')).toThrow()
  })
})

describe('parseSail', () => {
  it('gives each service the prefixes of the sets it names', () => {
    expect(parseSail(SAIL)).toEqual([
      { service: 'Claude-Agent', prefixes: ['34.27.226.157', '153.61.208.16'] },
      { service: 'Claude-User', prefixes: ['34.152.124.140', '216.73.216.0/22', '153.61.208.192/27'] },
      { service: 'ClaudeBot', prefixes: ['34.152.124.140', '216.73.216.0/22'] },
    ])
  })

  it('reads arrays written on one line', () => {
    expect(parseSail(SAIL_ONE_LINE)).toEqual([{ service: 'openai-mcp', prefixes: ['100.31.168.162/32', '104.192.219.204/30'] }])
  })

  it('throws when there are no services', () => {
    expect(() => parseSail('<!doctype html>')).toThrow()
  })
})

describe('parseSource and matching', () => {
  const anthropic = RANGE_SOURCES.find((s) => s.id === 'anthropic')!
  const entries: RangeEntry[] = [
    ...parseSource(anthropic, SAIL),
    ...parseSource(RANGE_SOURCES.find((s) => s.id === 'openai-user')!, JSON.stringify({ prefixes: [{ ipv4Prefix: '104.210.139.192/28' }] })),
  ]

  it('keeps only the services the source is listed for', () => {
    expect(entries.map((e) => `${e.operator}/${e.service}/${e.kind}`)).toEqual([
      'Anthropic/Claude-Agent/agent',
      'Anthropic/Claude-User/user',
      'Anthropic/ClaudeBot/crawler',
      'OpenAI/ChatGPT-User/user',
    ])
    expect(() => parseSource(anthropic, SAIL_ONE_LINE)).toThrow()
  })

  it('names the hosted agent browser', () => {
    const m = matchEntries('153.61.208.16', entries)
    expect(m).toEqual([{ operator: 'Anthropic', service: 'Claude-Agent', kind: 'agent', prefix: '153.61.208.16' }])
    expect(describeMatches(m)).toBe("Anthropic's Claude-Agent (a browser the vendor hosts for its agent)")
  })

  it('lists every service that shares the address', () => {
    const m = matchEntries('216.73.216.5', entries)
    expect(m.map((x) => x.service)).toEqual(['Claude-User', 'ClaudeBot'])
    expect(describeMatches(m)).toBe("Anthropic's Claude-User or ClaudeBot")
  })

  it('matches nothing for an ordinary address', () => {
    expect(matchEntries('73.1.2.3', entries)).toEqual([])
    expect(matchEntries('104.210.139.200', entries).map((x) => x.service)).toEqual(['ChatGPT-User'])
  })

  it('has a unique id and an https URL for every source', () => {
    expect(new Set(RANGE_SOURCES.map((s) => s.id)).size).toBe(RANGE_SOURCES.length)
    for (const s of RANGE_SOURCES) expect(s.url.startsWith('https://')).toBe(true)
  })
})
