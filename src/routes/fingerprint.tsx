import { Link, createFileRoute } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import { SiteHeader } from '~/components/SiteHeader'
import { CopyButton } from '~/components/CopyButton'
import { ExplainerSection } from '~/components/ExplainerSection'
import { onSummaryClick } from '~/lib/expand'
import { collectDevice, collectVoices } from '~/probe/device'
import { loadFingerprintPage } from '~/server/demo.functions'
import {
  LAYERS,
  VERDICTS,
  browserIdSource,
  buildComponents,
  compare,
  decodeShared,
  deviceIdSource,
  encodeShared,
  formatId,
  shortId,
  toShared,
  verdictText,
  type ComparedRow,
  type Comparison,
  type Component,
  type DeviceRaw,
  type Shared,
} from '~/lib/device-id'

/**
 * /fingerprint: a public, noindex demo of recognising one device across different browsers.
 * The page measures the machine under the browser, hashes the parts every browser reports alike into a
 * Device ID, and can compare itself with another browser through a link. Nothing is stored: the other
 * browser's measurements travel in the link's fragment, which is never sent to a server.
 */
export const Route = createFileRoute('/fingerprint')({
  loader: () => loadFingerprintPage(),
  staleTime: Infinity,
  shouldReload: false,
  head: () => ({
    meta: [
      { title: 'One device, every browser — Agent Stealth Bench' },
      {
        name: 'description',
        content: 'A live demo of cross-browser device fingerprinting: what stays the same when you switch from Chrome to Firefox to Safari.',
      },
      { name: 'robots', content: 'noindex, nofollow' },
    ],
  }),
  component: FingerprintPage,
})

const LINK_PREFIX = '#from='
const TONE = {
  pass: { text: 'text-pass', border: 'border-pass/40', bg: 'bg-pass/10', bar: 'bg-pass' },
  warn: { text: 'text-warn', border: 'border-warn/40', bg: 'bg-warn/10', bar: 'bg-warn' },
  fail: { text: 'text-fail', border: 'border-fail/40', bg: 'bg-fail/10', bar: 'bg-fail' },
}

// One measurement per page load, even when effects run twice (React StrictMode in dev).
let measureOnce: Promise<DeviceRaw> | null = null
const measure = () => (measureOnce ??= collectDevice())
let voicesOnce: Promise<string[] | null> | null = null
const listVoices = () => (voicesOnce ??= collectVoices())

function FingerprintPage() {
  const seen = Route.useLoaderData()
  const [measured, setMeasured] = useState<DeviceRaw | null>(null)
  // the voice list arrives seconds after the rest (undefined: still waiting)
  const [voices, setVoices] = useState<string[] | null | undefined>(undefined)
  const [failed, setFailed] = useState(false)
  const [ids, setIds] = useState<{ deviceId: string; browserId: string } | null>(null)
  const [fragment, setFragment] = useState<string | null>(null)
  const [origin, setOrigin] = useState('')

  useEffect(() => {
    let live = true
    setOrigin(location.origin)
    measure()
      .then((r) => live && setMeasured(r))
      .catch(() => live && setFailed(true))
    listVoices()
      .then((v) => live && setVoices(v))
      .catch(() => live && setVoices(null))
    const readHash = () => setFragment(location.hash.startsWith(LINK_PREFIX) ? location.hash.slice(LINK_PREFIX.length) : null)
    readHash()
    window.addEventListener('hashchange', readHash)
    return () => {
      live = false
      window.removeEventListener('hashchange', readHash)
    }
  }, [])

  const components = useMemo(() => (measured ? buildComponents({ ...measured, voices: voices ?? null }, seen) : null), [measured, voices, seen])

  useEffect(() => {
    if (!components) return
    let live = true
    Promise.all([shortId(deviceIdSource(components)), shortId(browserIdSource(components))]).then(
      ([deviceId, browserId]) => live && setIds({ deviceId, browserId }),
    )
    return () => {
      live = false
    }
  }, [components])

  const theirs = useMemo(() => (fragment ? decodeShared(fragment) : null), [fragment])
  const comparison = useMemo(() => (components && ids && theirs ? compare(components, ids, theirs) : null), [components, ids, theirs])
  const link = components && ids && origin ? `${origin}/fingerprint${LINK_PREFIX}${encodeShared(toShared(components, ids.deviceId, ids.browserId))}` : null
  const phase = failed ? 'failed' : ids ? 'ready' : 'measuring'
  const strict = components?.filter((c) => c.strict) ?? []
  const thisBrowser = components?.find((c) => c.id === 'browser')?.value ?? 'this browser'

  return (
    <div className="min-h-screen" data-fp-phase={phase}>
      <SiteHeader />

      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
        <p className="inline-flex items-center gap-2 rounded-full border border-ink-700 bg-ink-900/80 px-3 py-1 text-xs text-ink-300">
          <span className="h-1.5 w-1.5 rounded-full bg-signal" /> Live fingerprint demo
        </p>
        <h1 className="mt-5 font-display text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl">
          One device, <span className="text-signal">every browser</span>
        </h1>
        <p className="mt-4 max-w-3xl text-lg leading-relaxed text-ink-300">
          An ordinary browser fingerprint stops working the moment you switch browsers, because most of it measures the browser. This
          page measures the machine underneath, and shows which measurements stay the same in Chrome, Firefox and Safari.
        </p>

        <div className="mt-8 grid gap-4 md:grid-cols-2">
          <IdCard
            title="Device ID"
            tag="same in every browser"
            accent
            id={ids?.deviceId}
            failed={failed}
            data-device-id={ids?.deviceId ?? ''}
          >
            <p>Hashed only from measurements that every browser on this machine reports the same way. Open this page in another browser and it should not change.</p>
            {strict.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="What the Device ID is made of">
                {strict.map((c) => (
                  <li key={c.id}>
                    <a href={`#attr-${c.id}`} className="rounded-md bg-signal/10 px-2 py-1 text-xs text-signal hover:bg-signal/20">
                      {c.label}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </IdCard>
          <IdCard title="Browser ID" tag="this browser only" id={ids?.browserId} failed={failed} data-browser-id={ids?.browserId ?? ''}>
            <p>
              The classic fingerprint: canvas, audio, fonts, WebGL limits and the rest, all hashed together. It is far more detailed, and
              it changes when you switch browsers. Firefox adds noise to canvas readings, so there it also changes with every restart.
            </p>
          </IdCard>
        </div>

        <section className="card mt-4 p-5 sm:p-6" aria-live="polite" data-compare={comparison ? comparison.verdict : fragment ? 'bad-link' : 'none'}>
          {comparison && theirs ? (
            <Verdict comparison={comparison} theirs={theirs} thisBrowser={thisBrowser} link={link} />
          ) : (
            <TryIt link={link} failed={failed} badLink={!!fragment && !theirs} waiting={!!theirs && !comparison} />
          )}
        </section>

        <div className="mt-12 space-y-10">
          {LAYERS.map((layer, i) => (
            <LayerSection
              key={layer.key}
              step={i + 1}
              layer={layer}
              components={components?.filter((c) => c.layer === layer.key) ?? null}
              comparison={comparison}
              theirBrowser={theirs?.browser}
              waitingFor={voices === undefined ? 'voices' : null}
            />
          ))}
        </div>

        <Limits inputs={strict.length} />
      </main>

      <footer className="border-t border-ink-800 px-4 py-12 text-center">
        <p className="mx-auto max-w-xl text-ink-300">The same measurements feed the benchmark's bot checks.</p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          {/* Plain <a>: /signals scores the page request itself, so it must be a real document navigation. */}
          <a href="/signals" className="btn-ghost">See the bot signals</a>
          <Link to="/dashboard" className="btn-primary">Test my agent</Link>
        </div>
      </footer>
    </div>
  )
}

function IdCard({
  title,
  tag,
  id,
  failed,
  accent = false,
  children,
  ...rest
}: {
  title: string
  tag: string
  id: string | undefined
  failed: boolean
  accent?: boolean
  children: React.ReactNode
} & Record<`data-${string}`, string>) {
  return (
    <section className={`card p-5 sm:p-6 ${accent ? 'border-signal/40' : ''}`} {...rest}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-400">{title}</h2>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${accent ? 'bg-signal/10 text-signal' : 'bg-ink-800 text-ink-300'}`}>{tag}</span>
      </div>
      <div
        className={`mt-3 font-mono text-3xl font-medium tabular-nums sm:text-4xl ${id ? (accent ? 'text-signal' : 'text-ink-100') : 'text-ink-600'} ${id || failed ? '' : 'motion-safe:animate-pulse'}`}
      >
        {id ? formatId(id) : failed ? 'unavailable' : '····-····-····'}
      </div>
      <div className="mt-3 text-sm leading-relaxed text-ink-400">{children}</div>
    </section>
  )
}

function TryIt({ link, failed, badLink, waiting }: { link: string | null; failed: boolean; badLink: boolean; waiting: boolean }) {
  return (
    <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
      <div>
        <h2 className="font-display text-xl font-semibold">Test it with a second browser</h2>
        {badLink && (
          <p className="mt-2 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-ink-200" role="status">
            That comparison link is incomplete or damaged. Copy a fresh one from the other browser.
          </p>
        )}
        {waiting ? (
          <p className="mt-2 text-ink-300 motion-safe:animate-pulse">Measuring this browser to compare it with the one in your link…</p>
        ) : (
          <ol className="mt-3 space-y-1.5 text-ink-300">
            <li className="flex gap-3">
              <Step n={1} /> Copy the comparison link. It carries this browser's measurements.
            </li>
            <li className="flex gap-3">
              <Step n={2} /> Paste it into a different browser on this device: Chrome, Firefox, Safari, Edge, a private window.
            </li>
            <li className="flex gap-3">
              <Step n={3} /> That browser measures itself and tells you whether the two are the same device. Then try it from a
              different computer or phone.
            </li>
          </ol>
        )}
        <p className="mt-3 text-xs leading-relaxed text-ink-500">
          The measurements are not stored or sent anywhere: they sit in the part of the link after the #, which browsers never send to
          a server. The server sees only your address, which it looks up in a public IP-reputation service.
        </p>
      </div>
      {link ? (
        <CopyButton text={link} label="Copy comparison link" className="btn-primary px-5 py-3 text-base" />
      ) : (
        <button type="button" className="btn-primary px-5 py-3 text-base" disabled>
          {failed ? 'Could not measure' : 'Measuring…'}
        </button>
      )}
    </div>
  )
}

function Step({ n }: { n: number }) {
  return <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border border-signal/40 font-mono text-[11px] text-signal">{n}</span>
}

const NETWORK_TEXT: Record<Comparison['network'], string> = {
  address: 'same public address',
  near: 'close, not the same address',
  different: 'different network',
  unknown: 'not known',
}

function Verdict({ comparison: c, theirs, thisBrowser, link }: { comparison: Comparison; theirs: Shared; thisBrowser: string; link: string | null }) {
  const v = VERDICTS[c.verdict]
  const tone = TONE[v.tone]
  const pct = Math.round(c.deviceScore * 100)
  const sameDevice = c.verdict === 'same' || c.verdict === 'probable' || c.verdict === 'twin'
  const screensDiffer = !sameDevice && c.rows.gpu_math?.similarity === 1 && c.rows.screen_size?.similarity === 0
  const facts: { label: string; value: string; good: boolean | null }[] = [
    { label: 'Device ID', value: c.sameDeviceId ? 'identical' : 'different', good: c.sameDeviceId },
    { label: 'Browser ID', value: c.sameBrowserId ? 'identical' : 'different, as expected', good: null },
    { label: 'Device attributes', value: `${c.agreed} of ${c.compared} agree`, good: c.deviceScore >= 0.9 ? true : c.deviceScore < 0.7 ? false : null },
    { label: 'Network', value: NETWORK_TEXT[c.network], good: c.network === 'address' ? true : c.network === 'different' ? false : null },
  ]
  return (
    <div data-verdict={c.verdict} data-device-score={pct}>
      <p className="text-xs font-medium uppercase tracking-wider text-ink-500">
        {thisBrowser} compared with {theirs.browser}
      </p>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className={`font-display text-3xl font-semibold ${tone.text}`}>{c.sameBrowserId ? 'Same browser' : v.title}</h2>
        <span className="text-ink-400">
          <span className={`font-mono text-lg tabular-nums ${tone.text}`}>{pct}%</span> device match
        </span>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-ink-800" aria-hidden>
        <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${Math.max(2, pct)}%` }} />
      </div>
      <p className="mt-4 max-w-3xl leading-relaxed text-ink-300">
        {c.sameBrowserId
          ? 'This link was made in this same browser, so everything matches. Open it in a different browser to see what survives the switch.'
          : verdictText(c)}
      </p>
      {screensDiffer && (
        <p className="mt-3 max-w-3xl rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-ink-200">
          The GPU matches but the screen does not. If the two browser windows are on different monitors, put them on the same one and
          reload: the screen is part of the Device ID.
        </p>
      )}
      <dl className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {facts.map((f) => (
          <div key={f.label} className="rounded-lg border border-ink-800 bg-ink-950/60 px-3 py-2">
            <dt className="text-[11px] uppercase tracking-wider text-ink-500">{f.label}</dt>
            <dd className={`mt-0.5 text-sm font-medium ${f.good === true ? 'text-pass' : f.good === false ? 'text-fail' : 'text-ink-200'}`}>{f.value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        {link && <CopyButton text={link} label="Copy this browser's link" />}
        <a href="/fingerprint" className="btn-ghost py-1.5">Clear comparison</a>
        <span className="text-xs text-ink-500">Each attribute below shows how it compared.</span>
      </div>
    </div>
  )
}

function LayerSection({
  step,
  layer,
  components,
  comparison,
  theirBrowser,
  waitingFor,
}: {
  step: number
  layer: (typeof LAYERS)[number]
  components: Component[] | null
  comparison: Comparison | null
  theirBrowser: string | undefined
  /** an attribute the browser has not answered yet */
  waitingFor: string | null
}) {
  return (
    <section id={`layer-${layer.key}`} className="scroll-mt-20" data-layer={layer.key}>
      <div className="flex items-start gap-3">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-signal/40 font-mono text-sm text-signal">{step}</span>
        <div className="min-w-0">
          <h2 className="font-display text-2xl font-semibold">{layer.title}</h2>
          <p className="mt-1 max-w-3xl leading-relaxed text-ink-400">{layer.blurb}</p>
        </div>
      </div>
      <div className="card mt-5 overflow-hidden">
        {components ? (
          <ul className="divide-y divide-ink-800">
            {components.map((c) => (
              <AttributeRow key={c.id} component={c} compared={comparison?.rows[c.id]} comparing={!!comparison} theirBrowser={theirBrowser} waiting={c.id === waitingFor} />
            ))}
          </ul>
        ) : (
          <p className="px-5 py-4 text-sm text-ink-500 motion-safe:animate-pulse">Measuring…</p>
        )}
      </div>
    </section>
  )
}

function RolePill({ component: c, compared, comparing }: { component: Component; compared: ComparedRow | undefined; comparing: boolean }) {
  const pill = 'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium'
  if (comparing && c.weight > 0) {
    const sim = compared?.similarity ?? null
    if (sim === null) return <span className={`${pill} bg-ink-800/60 text-ink-400`}>Not compared</span>
    if (sim === 1) return <span className={`${pill} bg-pass/15 text-pass`}>✓ Match</span>
    if (sim > 0) return <span className={`${pill} bg-warn/15 text-warn`}>≈ {Math.round(sim * 100)}% match</span>
    return <span className={`${pill} bg-fail/15 text-fail`}>✕ Differs</span>
  }
  if (c.strict) return <span className={`${pill} bg-signal/10 text-signal`}>In Device ID</span>
  if (c.weight > 0) return <span className={`${pill} bg-info/10 text-info`}>Compared</span>
  return <span className={`${pill} bg-ink-800/60 text-ink-400`}>Browser only</span>
}

function AttributeRow({
  component: c,
  compared,
  comparing,
  theirBrowser,
  waiting,
}: {
  component: Component
  compared: ComparedRow | undefined
  comparing: boolean
  theirBrowser: string | undefined
  waiting: boolean
}) {
  const sim = compared?.similarity ?? null
  const state = !comparing || !c.weight ? 'solo' : sim === null ? 'skipped' : sim === 1 ? 'match' : sim > 0 ? 'partial' : 'differs'
  // the other browser's value is worth a line when it isn't simply the same thing again
  const showTheirs = comparing && c.weight > 0 && compared?.theirs != null && state !== 'match'
  return (
    <li id={`attr-${c.id}`} data-attr={c.id} data-match={waiting ? 'waiting' : state} className="scroll-mt-20">
      <details className="group">
        <summary
          onClick={onSummaryClick}
          className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 px-4 py-3 hover:bg-ink-850/60 sm:grid-cols-[8.5rem_minmax(0,1fr)_auto] sm:px-5 [&::-webkit-details-marker]:hidden"
        >
          <span className="order-2 pt-0.5 sm:order-1">
            <RolePill component={c} compared={compared} comparing={comparing} />
          </span>
          <span className="order-1 min-w-0 sm:order-2">
            <span className="block font-medium">{c.label}</span>
            <span
              className={`block text-sm [overflow-wrap:anywhere] ${c.key === null && c.weight > 0 ? 'text-ink-500' : 'text-ink-400'} ${waiting ? 'motion-safe:animate-pulse' : ''}`}
              data-attr-value
            >
              {waiting ? 'Waiting for the browser to list them…' : c.value}
            </span>
            {showTheirs && (
              <span className="mt-0.5 block text-sm text-ink-500 [overflow-wrap:anywhere]">
                {theirBrowser ?? 'Other browser'}: {compared!.theirs}
              </span>
            )}
          </span>
          <span className="order-3 hidden pt-1 text-xs text-ink-500 transition-transform group-open:rotate-90 sm:block" aria-hidden>
            ▸
          </span>
        </summary>
        <div data-expand>
          <div className="px-4 pb-5 sm:px-5 sm:pl-[calc(8.5rem+2rem)]">
            <ExplainerSection label="How it is measured">
              <p className="max-w-2xl text-sm leading-relaxed text-ink-300">{c.how}</p>
            </ExplainerSection>
            <ExplainerSection label="Where it falls short">
              <p className="max-w-2xl text-sm leading-relaxed text-ink-300">{c.limits}</p>
            </ExplainerSection>
            {comparing && state === 'skipped' && (
              <ExplainerSection label="In this comparison">
                <p className="max-w-2xl text-sm leading-relaxed text-ink-300">
                  One of the two browsers gave no usable answer, so this attribute was left out. A hidden value is not evidence either way.
                </p>
              </ExplainerSection>
            )}
          </div>
        </div>
      </details>
    </li>
  )
}

const BEYOND: { title: string; text: string }[] = [
  {
    title: 'It identifies a model, not a unit',
    text: 'Two laptops of the same model, set up the same way, get the same Device ID. Here only the network separates them. Telling identical hardware apart takes measurements of manufacturing variation, such as timing how each GPU core actually executes work.',
  },
  {
    title: 'Deeper hardware measurement',
    text: 'This page asks the GPU 160 sums. A commercial system measures far more of the hardware: more of the GPU, the audio stack, the display pipeline, the sensors on a phone. Every extra measurement that survives a browser switch splits the crowd again.',
  },
  {
    title: 'The network below the browser',
    text: 'This server sees an IP address and a TLS fingerprint. A system that runs its own network edge can also read the TCP/IP handshake, which is produced by the operating system and is the same for every browser on it.',
  },
  {
    title: 'Fuzzy matching against history',
    text: 'This page compares two snapshots with fixed weights. A real system stores every visit and matches a new one against millions with learned weights, so a device is still recognised after a driver update, a new monitor or a move to another network.',
  },
]

function Limits({ inputs }: { inputs: number }) {
  return (
    <section className="mt-14" data-limits>
      <h2 className="font-display text-2xl font-semibold">What this demo leaves out</h2>
      <p className="mt-1 max-w-3xl leading-relaxed text-ink-400">
        The Device ID above is coarse on purpose. It is built from {inputs || 'a handful of'} measurements, where the products that sell
        cross-browser recognition use hundreds. Four things separate the two.
      </p>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {BEYOND.map((b) => (
          <div key={b.title} className="card p-5">
            <h3 className="font-display font-semibold">{b.title}</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-400">{b.text}</p>
          </div>
        ))}
      </div>
      <div className="card mt-4 p-5">
        <h3 className="font-display font-semibold">How browsers push back</h3>
        <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-ink-400">
          Safari hides the GPU's name and rounds the core count. Firefox adds noise to what a page reads back from a canvas, and hides
          fonts in private windows. Brave randomises most of these per site and per session. Tor Browser goes furthest and makes every
          user report the same values. The rows above marked "Not compared" or shown in grey are those defences at work in the browser
          you are using.
        </p>
      </div>
    </section>
  )
}
