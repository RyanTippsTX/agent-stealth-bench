import type { SignalContext, SignalDef } from './types'
import { ipFamily, isPublicIp, sameAddress } from '../ip'
import { uncertainAddress } from './middleware-reading'

/** The optional WebRTC probe reports address candidates and how its attempt ended. */

const na = (summary: string) => ({ status: 'na' as const, summary })

/** Why a visit has no WebRTC reading. */
const noWebRtc = (ctx: SignalContext) =>
  na(
    !ctx.page
      ? 'No page request recorded.'
      : ctx.jsBeacon || ctx.fingerprint || ctx.behavior
        ? 'No WebRTC reading received. This check is optional and runs only if enabled.'
        : 'No JavaScript ran that we could observe. The optional WebRTC check needs JavaScript.',
  )

export const webrtcSignals: SignalDef[] = [
  {
    id: 'webrtc_address',
    name: 'WebRTC and page request addresses',
    category: 'consistency',
    weight: 3,
    reach: 'advanced',
    how: 'If you opt in, your browser tries to contact public STUN servers operated by Google and Cloudflare. They can see the network address used for WebRTC. This check compares the reported address with the page request address. A difference can produce a warning. Skipping the check adds no points.',
    otherCauses: 'A VPN, a workplace gateway, a mobile carrier or different routes for IPv4 and IPv6 can produce different addresses during one visit. A mismatch cannot identify a proxy or a person.',
    evaluate(ctx) {
      const w = ctx.webrtc
      if (!w) return noWebRtc(ctx)
      const skipped = uncertainAddress(ctx)
      if (skipped) return skipped
      const from = ctx.page?.ip
      if (!w.supported || !w.srflx.length) return na(w.supported ? 'No STUN address was reported for comparison.' : 'WebRTC was unavailable for this check.')
      if (!from) return na('The address the page was requested from is not known, so there is nothing to compare.')
      if (!isPublicIp(from)) return na(`The page was requested from a local address (${from}), so there is nothing to compare.`)
      if (w.srflx.some((a) => sameAddress(a, from)))
        return { status: 'pass', summary: 'The WebRTC and page request addresses match under this check.', evidence: { request: from, stun: w.srflx } }
      const there = w._intel?.ok ? w._intel : null
      const here = ctx.page?.ipIntel?.ok ? ctx.page.ipIntel : null
      const other = there?.ip ?? w.srflx[0]
      const net = (i: typeof here) => (i ? `${i.company || i.asnOrg || 'unknown network'}${i.asn ? `, AS${i.asn}` : ''}` : 'network not looked up')
      const evidence = { request: from, requestNetwork: net(here), stun: w.srflx, stunNetwork: net(there) }
      // carrier-grade NAT hands one subscriber several public addresses, and a dual-stack line has one per family
      if (there?.asn && here?.asn && there.asn === here.asn)
        return { status: 'pass', summary: `The STUN address differs but is on the same network (${net(here)}).`, evidence }
      if (!there && ipFamily(other) !== ipFamily(from))
        return { status: 'info', summary: `Not comparable: the page was requested over IPv${ipFamily(from)} and the STUN answer is IPv${ipFamily(other)}, and the second network was not looked up.`, evidence }
      if (there && here)
        return {
          status: 'warn',
          summary: `The page request came from ${from} (${net(here)}). STUN reported ${other} (${net(there)}${there.isDatacenter ? ', a datacenter' : ''}).`,
          evidence,
        }
      return { status: 'warn', summary: `The page was requested from ${from}, but a STUN server sees this browser at ${other}.`, evidence }
    },
  },
  {
    id: 'webrtc_available',
    name: 'WebRTC availability',
    category: 'automation',
    weight: 0,
    reach: 'advanced',
    how: 'If you opt in, the page checks whether the browser supports WebRTC and gets an address from a public STUN server before the time limit. Skipping this check has no effect on the score.',
    otherCauses: 'A browser policy, privacy setting, firewall or slow network can prevent a response. A missing reading can also mean the optional check never ran.',
    evaluate(ctx) {
      const w = ctx.webrtc
      if (!w) return noWebRtc(ctx)
      const evidence = { ended: w.ended, ms: w.ms, candidates: w.candidates, ...(w.error ? { error: w.error } : {}) }
      if (!w.supported) return { status: 'info', summary: 'The browser did not expose RTCPeerConnection.', evidence }
      if (w.srflx.length) return { status: 'pass', summary: `The browser reported a STUN address. The check took ${w.ms} ms.`, evidence }
      if (w.ended === 'error') return { status: 'info', summary: `WebRTC is present but could not start: ${w.error ?? 'unknown error'}.`, evidence }
      return {
        status: 'info',
        summary: `No STUN address was reported (${w.ended === 'timeout' ? `gave up after ${(w.ms / 1000).toFixed(1)} s` : `gathering ended after ${w.ms} ms`}, ${w.candidates.host} local candidate${w.candidates.host === 1 ? '' : 's'}).`,
        evidence,
      }
    },
  },
]
