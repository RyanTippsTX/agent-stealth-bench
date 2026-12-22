import { describe, expect, it } from 'vitest'
import { parseJa4, readJa4 } from './ja4'

// Measured against this app's Vercel deployment, December 2026.
const CHROME_159 = 't13d1517h2_8daaf6152771_cb7bf5808d99'
const FIREFOX_160 = 't13d1517h2_8daaf6152771_3cbfd9057e0d'
const APPLE = 't13d2013h2_a09f3c656075_7f0f34a4126d'
const CURL = 't13d4907h2_0d8feac7bc37_7395dae3b2f3'
const NODE = 't13d5212h1_b262b3658495_8e6e362c5eac'
const PYTHON = 't12d380500_10ed599f3404_67a080e8974e'

describe('parseJa4', () => {
  it('splits a fingerprint into its parts', () => {
    expect(parseJa4(CHROME_159)).toMatchObject({ transport: 't', tlsVersion: '13', ciphers: 15, extensions: 17, alpn: 'h2', cipherHash: '8daaf6152771' })
    expect(parseJa4(PYTHON)).toMatchObject({ tlsVersion: '12', ciphers: 38, alpn: '00' })
  })
  it('rejects anything that is not a JA4', () => {
    for (const v of [null, undefined, '', 'not-a-ja4', '771,4865-4866,0-23,29-23,0']) expect(parseJa4(v)).toBeNull()
  })
})

describe('readJa4', () => {
  it('knows the browser stacks', () => {
    expect(readJa4(CHROME_159)?.families).toEqual(['chromium', 'firefox'])
    expect(readJa4(APPLE)?.families).toEqual(['safari'])
  })
  it('cannot tell current Firefox from Chrome: their cipher lists hash alike', () => {
    expect(readJa4(FIREFOX_160)?.families).toEqual(readJa4(CHROME_159)?.families)
  })
  it('recognises HTTP libraries, and that they are not shaped like a browser', () => {
    expect(readJa4(CURL)).toMatchObject({ library: true, families: [] })
    expect(readJa4(NODE)).toMatchObject({ library: true, browserShaped: false })
    expect(readJa4(PYTHON)).toMatchObject({ library: true, browserShaped: false })
  })
  it('treats an unknown handshake as unknown, not as a match', () => {
    expect(readJa4('t13d1516h2_000000000000_111111111111')).toMatchObject({ families: [], library: false, browserShaped: true })
  })
  it('accepts QUIC for any browser, since its cipher list is the same everywhere', () => {
    expect(readJa4('q13d0312h3_55b375c5d22e_178839b6cec1')?.families).toHaveLength(3)
  })
})
