import { useEffect, useId, useRef, useState, type MouseEvent } from 'react'
import type { WebRtcData } from '~/lib/probe-types'
import { probeWebRtc } from '~/probe/webrtc'

type Props = {
  scope: 'task' | 'demo'
  locked?: boolean
  onStart: () => void
  onReading: (reading: WebRtcData | null) => void
}

/** One activation on this page only. Rendering, hydration and subsequent visits never start STUN. */
export function OptionalNetworkCheck({ scope, locked, onStart, onReading }: Props) {
  const description = useId()
  const started = useRef(false)
  const [ready, setReady] = useState(false)
  const [status, setStatus] = useState<'off' | 'checking' | 'done' | 'unavailable'>('off')
  useEffect(() => setReady(true), [])

  async function start(event: MouseEvent<HTMLButtonElement>) {
    if (!ready || locked || started.current || !event.isTrusted) return
    started.current = true
    onStart()
    setStatus('checking')
    let reading: WebRtcData | null = null
    try {
      reading = await probeWebRtc(event.nativeEvent)
    } catch {
      // Some privacy tools block access to the API itself.
    }
    setStatus(reading?.srflx.length ? 'done' : 'unavailable')
    onReading(reading)
  }

  return (
    <div className="text-sm leading-relaxed text-ink-300" data-webrtc-state={status}>
      <p id={description}>
        <strong className="font-medium text-ink-200">Optional network check.</strong>{' '}
        If you opt in, WebRTC asks Google and Cloudflare STUN servers for your address. They may see an IP your proxy hides.{' '}
        {scope === 'task'
          ? 'The server saves the public addresses for the run creator and may look them up. You can skip this without penalty.'
          : 'The reading stays in this tab. Skipping leaves the check unscored.'}
      </p>
      <button
        type="button"
        data-privacy-control
        data-webrtc-opt-in
        disabled={!ready || locked}
        aria-disabled={status !== 'off'}
        aria-describedby={description}
        onClick={start}
        className="btn-ghost mt-2 text-xs aria-disabled:cursor-default aria-disabled:text-ink-300"
      >
        <span aria-live="polite">
          {status === 'off' ? 'Run WebRTC check once' : status === 'checking' ? 'Checking…' : status === 'done' ? 'Check complete' : 'No address returned'}
        </span>
      </button>
    </div>
  )
}
