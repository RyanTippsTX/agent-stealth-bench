import type { WebRtcData } from '~/lib/probe-types'

/**
 * Asks public STUN servers what address this browser's own connections come from.
 *
 * Setting up a WebRTC connection starts with the browser sending a small UDP packet to a STUN server,
 * which answers with the address it saw the packet arrive from. A page can read that answer without
 * any permission. The packet usually leaves the machine directly, not through the proxy the browser
 * uses for web pages, so the address in the answer is the machine's real one. The server compares it
 * with the address the page request came from (the webrtc_address signal).
 *
 * No connection is ever made: the probe only gathers candidates, then closes. Local addresses are
 * counted and never read.
 */
const STUN_SERVERS = ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478']
/** A blocked STUN request never answers; the probe gives up after this long. */
const GIVE_UP_MS = 3000
/** After the first answer, how long to wait for a second (the other address family, the other server). */
const SETTLE_MS = 400

export function probeWebRtc(): Promise<WebRtcData> {
  const t0 = performance.now()
  const result = (d: Omit<WebRtcData, 'ms'>): WebRtcData => ({ ...d, ms: Math.round(performance.now() - t0) })
  const counts = { host: 0, srflx: 0, relay: 0, other: 0 }
  const Ctor: typeof RTCPeerConnection | undefined = window.RTCPeerConnection ?? (window as any).webkitRTCPeerConnection
  if (typeof Ctor !== 'function') return Promise.resolve(result({ supported: false, srflx: [], candidates: counts, ended: 'unsupported' }))

  return new Promise((resolve) => {
    const srflx = new Set<string>()
    let pc: RTCPeerConnection | null = null
    let finished = false
    let settle: ReturnType<typeof setTimeout> | undefined
    const finish = (ended: WebRtcData['ended'], error?: string) => {
      if (finished) return
      finished = true
      clearTimeout(giveUp)
      clearTimeout(settle)
      try {
        pc?.close()
      } catch {}
      resolve(result({ supported: true, srflx: Array.from(srflx).slice(0, 6), candidates: counts, ended, ...(error ? { error: error.slice(0, 200) } : {}) }))
    }
    const giveUp = setTimeout(() => finish('timeout'), GIVE_UP_MS)
    try {
      pc = new Ctor({ iceServers: [{ urls: STUN_SERVERS }] })
      pc.onicecandidate = (e) => {
        // a null candidate (an empty one in Firefox) means gathering is over
        if (!e.candidate || !e.candidate.candidate) return finish('complete')
        // candidate:<foundation> <component> <transport> <priority> <address> <port> typ <type> ...
        const parts = e.candidate.candidate.split(' ')
        const type = e.candidate.type ?? parts[7]
        if (type === 'srflx') {
          counts.srflx++
          const address = e.candidate.address ?? parts[4]
          if (address) srflx.add(address)
          settle ??= setTimeout(() => finish('answered'), SETTLE_MS)
        } else if (type === 'host') counts.host++
        else if (type === 'relay') counts.relay++
        else counts.other++
      }
      // a data channel gives the offer something to gather candidates for, with no camera or microphone
      pc.createDataChannel('')
      pc.createOffer()
        .then((offer) => pc!.setLocalDescription(offer))
        .catch((e) => finish('error', String(e?.message ?? e)))
    } catch (e) {
      finish('error', String((e as Error)?.message ?? e))
    }
  })
}
