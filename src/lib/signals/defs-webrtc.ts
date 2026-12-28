import type { SignalContext, SignalDef } from './types'
import { ipFamily, isPublicIp, sameAddress } from '../ip'

/**
 * The two signals read from the page's WebRTC probe (src/probe/webrtc.ts): whether the browser's own
 * address is the one the page was requested from, and whether WebRTC works at all.
 */

const na = (summary: string) => ({ status: 'na' as const, summary })

/** Why a visit has no WebRTC reading. */
const noWebRtc = (ctx: SignalContext) =>
  na(
    !ctx.page
      ? 'Page was never loaded.'
      : ctx.jsBeacon || ctx.fingerprint || ctx.behavior
        ? 'Not measured: the page sent no WebRTC reading. It takes up to three seconds after the page loads.'
        : 'No JavaScript ran, so the page could not ask.',
  )

export const webrtcSignals: SignalDef[] = [
  {
    id: 'webrtc_address',
    name: 'WebRTC address matches the request',
    category: 'consistency',
    weight: 3,
    reach: 'advanced',
    how: 'A browser can be asked what address its own connections come from. Starting a WebRTC connection sends a small packet to a public STUN server, which answers with the address it saw, and a page may read the answer without any permission. That packet usually leaves the machine directly, not through the proxy the browser uses for web pages. So when the page was requested from one network and the browser\'s own packets come from another, the web traffic is going through a proxy or VPN. This is the check aimed at residential proxies, whose addresses look like a home\'s. People on a VPN or a company network set it off too, so a mismatch warns and never fails.',
    evade: 'Run the browser on the network it appears to be on. A browser behind a proxy has to send WebRTC through the proxy too, or turn WebRTC off, and having it off is noticed on its own (see the next signal).',
    evaluate(ctx) {
      const w = ctx.webrtc
      if (!w) return noWebRtc(ctx)
      const from = ctx.page?.ip
      if (!w.supported || !w.srflx.length) return na(w.supported ? 'No STUN server answered, so there is no address to compare.' : 'WebRTC is off in this browser, so there is no address to compare.')
      if (!from) return na('The address the page was requested from is not known, so there is nothing to compare.')
      if (!isPublicIp(from)) return na(`The page was requested from a local address (${from}), so there is nothing to compare.`)
      if (w.srflx.some((a) => sameAddress(a, from)))
        return { status: 'pass', summary: 'A STUN server sees this browser at the address the page was requested from.', evidence: { request: from, stun: w.srflx } }
      const there = w._intel?.ok ? w._intel : null
      const here = ctx.page?.ipIntel?.ok ? ctx.page.ipIntel : null
      const other = there?.ip ?? w.srflx[0]
      const net = (i: typeof here) => (i ? `${i.company || i.asnOrg || 'unknown network'}${i.asn ? `, AS${i.asn}` : ''}` : 'network not looked up')
      const evidence = { request: from, requestNetwork: net(here), stun: w.srflx, stunNetwork: net(there) }
      // carrier-grade NAT hands one subscriber several public addresses, and a dual-stack line has one per family
      if (there?.asn && here?.asn && there.asn === here.asn)
        return { status: 'pass', summary: `A STUN server sees a different address on the same network (${net(here)}). Carrier NAT and dual-stack lines do this.`, evidence }
      if (!there && ipFamily(other) !== ipFamily(from))
        return { status: 'info', summary: `Not comparable: the page was requested over IPv${ipFamily(from)} and the STUN answer is IPv${ipFamily(other)}, and the second network was not looked up.`, evidence }
      if (there && here)
        return {
          status: 'warn',
          summary: `The page was requested from ${from} (${net(here)}), but this browser's own packets come from ${other} (${net(there)}${there.isDatacenter ? ', a datacenter' : ''}). The web traffic goes through a proxy or VPN.`,
          evidence,
        }
      return { status: 'warn', summary: `The page was requested from ${from}, but a STUN server sees this browser at ${other}.`, evidence }
    },
  },
  {
    id: 'webrtc_available',
    name: 'WebRTC is available',
    category: 'automation',
    weight: 0,
    reach: 'advanced',
    how: 'Chrome, Firefox and Safari all ship with WebRTC on, and on an ordinary network a STUN server answers within a fraction of a second. Browsers built for automation, containers without outbound UDP, and browsers hardened to hide the address behind a proxy have it off or get no answer. Privacy-minded people and some company networks block it as well, so this is reported without a verdict and is not scored.',
    evade: 'Leave WebRTC on and let it reach the network. A browser that must hide its address can route WebRTC through the same proxy as its web traffic.',
    evaluate(ctx) {
      const w = ctx.webrtc
      if (!w) return noWebRtc(ctx)
      const evidence = { ended: w.ended, ms: w.ms, candidates: w.candidates, ...(w.error ? { error: w.error } : {}) }
      if (!w.supported) return { status: 'info', summary: 'This browser has no RTCPeerConnection: WebRTC is switched off or was removed.', evidence }
      if (w.srflx.length) return { status: 'pass', summary: `A STUN server answered in ${w.ms} ms.`, evidence }
      if (w.ended === 'error') return { status: 'info', summary: `WebRTC is present but could not start: ${w.error ?? 'unknown error'}.`, evidence }
      return {
        status: 'info',
        summary: `WebRTC is present but no STUN server answered (${w.ended === 'timeout' ? `gave up after ${(w.ms / 1000).toFixed(1)} s` : `gathering ended after ${w.ms} ms`}, ${w.candidates.host} local candidate${w.candidates.host === 1 ? '' : 's'}). Outbound UDP is blocked, or WebRTC is limited to the proxy.`,
        evidence,
      }
    },
  },
]
