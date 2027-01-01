import { Link, createFileRoute } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import { SiteFooter, SiteHeader } from '~/components/SiteHeader'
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
  HIGH_OVERLAP,
  PARTIAL_OVERLAP,
  MIN_READINGS,
  type ComparedRow,
  type Comparison,
  type Component,
  type DeviceRaw,
  type Shared,
} from '~/lib/device-id'

/**
 * A public experiment comparing browser snapshots. The fragment is readable by anyone with
 * the link. The server separately sees the request and may cache IP lookup results.
 */
export const Route = createFileRoute('/fingerprint')({
  loader: () => loadFingerprintPage(),
  // A link hover should not trigger the server's IP lookup.
  preload: false,
  staleTime: Infinity,
  shouldReload: false,
  head: () => ({
    meta: [
      { title: 'Browser similarity experiment — Agent Stealth Bench' },
      {
        name: 'description',
        content: 'Compare two browser fingerprints and explore how hardware, privacy settings and software affect their similarity.',
      },
      { name: 'robots', content: 'noindex, nofollow' },
    ],
  }),
  component: FingerprintPage,
})

const LINK_PREFIX = '#from='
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

  function clearComparison() {
    // Replace the current entry so the Back button does not immediately restore the sensitive link.
    history.replaceState(history.state, '', location.pathname + location.search)
    setFragment(null)
  }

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

  const theirs = useMemo(() => (fragment !== null ? decodeShared(fragment) : null), [fragment])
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
          <span className="h-1.5 w-1.5 rounded-full bg-signal" /> Browser similarity experiment
        </p>
        <h1 className="mt-5 font-display text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl">
          Compare two <span className="text-signal">browser snapshots</span>
        </h1>
        <p className="mt-4 max-w-3xl text-lg leading-relaxed text-ink-300">
          Try another browser or a private window to see which readings change. Different devices can look alike,
          and one device can give different answers. A fingerprint can’t prove who you are or which device you used.
        </p>
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-ink-300">
          This experiment runs in your browser. The server sees request details, including your IP address, and may cache the IP lookup.
          It creates no dashboard run.{' '}
          <a href="/privacy" className="text-signal underline underline-offset-2">Privacy details</a>
        </p>

        <section className="card mt-8 p-5 sm:p-6" aria-live="polite" data-compare={comparison?.verdict ?? (fragment === null ? 'none' : theirs ? 'waiting' : 'bad-link')}>
          {comparison && theirs ? (
            <Verdict comparison={comparison} theirs={theirs} thisBrowser={thisBrowser} />
          ) : (
            <TryIt failed={failed} badLink={fragment !== null && !theirs} waiting={!!theirs && !comparison} />
          )}
          <div className="mt-5 border-t border-ink-700 pt-4">
            <p className="max-w-3xl text-sm leading-relaxed text-ink-300">
              <strong className="font-medium text-ink-100">Keep comparison links private.</strong> Anyone with the link can read the sensitive
              summaries after the <code className="font-mono text-ink-100">#</code>, including hashes, screen and language settings, fonts,
              voices, time zone and network number. The browser leaves this fragment out of the page request, but history and clipboard
              sync may keep copies.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              {link ? (
                <CopyButton text={link} label={comparison ? 'Copy this browser’s link' : 'Copy comparison link'} className="btn-primary px-4 py-2.5" />
              ) : (
                <button type="button" className="btn-primary" disabled>{failed ? 'Could not measure' : 'Measuring…'}</button>
              )}
              {fragment !== null && <button type="button" className="btn-ghost" onClick={clearComparison}>Clear comparison</button>}
            </div>
          </div>
        </section>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <HashCard
            title="Setup hash"
            tag="Selected readings"
            accent
            id={ids?.deviceId}
            failed={failed}
            data-device-id={ids?.deviceId ?? ''}
          >
            <p>A short summary of hardware and system settings that may overlap across browsers. Many setups can share it.</p>
            {strict.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Inputs to the setup hash">
                {strict.map((c) => (
                  <li key={c.id}>
                    <a
                      href={`#attr-${c.id}`}
                      onClick={(e) => {
                        // Keep the comparison fragment in place while inspecting its inputs.
                        if (fragment !== null) {
                          e.preventDefault()
                          document.getElementById(`attr-${c.id}`)?.scrollIntoView()
                        }
                      }}
                      className="rounded-md bg-signal/10 px-2 py-1 text-xs text-signal hover:bg-signal/20"
                    >
                      {c.label}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </HashCard>
          <HashCard title="Browser hash" tag="Broader sample" id={ids?.browserId} failed={failed} data-browser-id={ids?.browserId ?? ''}>
            <p>
              A broader summary that includes canvas rendering, audio processing and browser settings. Updates and privacy protections
              can change this hash from one visit to the next.
            </p>
          </HashCard>
        </div>

        {!failed && (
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
        )}

        <Limits inputs={strict.length} />
        <section className="mt-8 border-t border-ink-800 px-4 pt-10 text-center lg:col-span-full">
          <p className="mx-auto max-w-xl text-ink-300">Explore the request and interaction readings used by the benchmark.</p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            {/* Plain <a>: /signals scores the page request itself, so it must be a real document navigation. */}
            <a href="/signals" className="btn-ghost">Open the live playground</a>
            <Link to="/dashboard" className="btn-primary">Test my agent</Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  )
}

function HashCard({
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
    <section className={`card min-w-0 p-5 sm:p-6 ${accent ? 'border-signal/40' : ''}`} {...rest}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-400">{title}</h2>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${accent ? 'bg-signal/10 text-signal' : 'bg-ink-800 text-ink-300'}`}>{tag}</span>
      </div>
      <div
        className={`mt-3 break-all font-mono text-2xl font-medium tabular-nums sm:text-3xl lg:text-4xl ${id ? (accent ? 'text-signal' : 'text-ink-100') : 'text-ink-600'} ${id || failed ? '' : 'motion-safe:animate-pulse'}`}
      >
        {id ? formatId(id) : failed ? 'unavailable' : '····-····-····'}
      </div>
      <div className="mt-3 text-sm leading-relaxed text-ink-300">{children}</div>
    </section>
  )
}

function TryIt({ failed, badLink, waiting }: { failed: boolean; badLink: boolean; waiting: boolean }) {
  return (
    <div>
      <h2 className="font-display text-xl font-semibold">Try a second browser</h2>
      {badLink && (
        <p className="mt-2 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-ink-200" role="status">
          This comparison link is incomplete or damaged. Copy a fresh one from the other browser.
        </p>
      )}
      <p className="mt-2 max-w-3xl leading-relaxed text-ink-300">
        {failed
          ? 'This browser could not supply a snapshot. You can still read how the experiment works below.'
          : waiting
            ? 'Measuring this browser to compare it with the snapshot in the link…'
            : 'Copy the link and open it in another browser. Compare the readings side by side, then repeat with a different display or privacy setting.'}
      </p>
    </div>
  )
}

const NETWORK_TEXT: Record<Comparison['network'], string> = {
  matches: 'Numbers match',
  differs: 'Numbers differ',
  unknown: 'Not compared',
}

function Verdict({ comparison: c, theirs, thisBrowser }: { comparison: Comparison; theirs: Shared; thisBrowser: string }) {
  const v = VERDICTS[c.verdict]
  const pct = c.verdict === 'insufficient' ? null : Math.floor(c.deviceScore * 100)
  const screensDiffer = c.rows.gpu_math?.similarity === 1 && c.rows.screen_size?.similarity === 0
  const facts = [
    { label: 'Setup hashes', value: c.sameDeviceId ? 'Match' : 'Differ' },
    { label: 'Browser hashes', value: c.sameBrowserId ? 'Match' : 'Differ' },
    { label: 'Hardware & system', value: `${c.agreed} of ${c.compared} agree` },
    { label: 'Network number', value: NETWORK_TEXT[c.network] },
  ]
  return (
    <div data-verdict={c.verdict} data-device-score={pct ?? ''}>
      <p className="text-xs font-medium uppercase tracking-wider text-ink-300 [overflow-wrap:anywhere]">
        {thisBrowser} compared with {theirs.browser}
      </p>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="font-display text-3xl font-semibold text-signal">{v.title}</h2>
        {pct !== null && <span className="font-mono text-sm tabular-nums text-ink-200">{pct}% weighted overlap</span>}
      </div>
      {pct !== null && (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-ink-800" aria-hidden>
          <div className="h-full rounded-full bg-signal" style={{ width: `${pct}%` }} />
        </div>
      )}
      <p className="mt-4 max-w-3xl leading-relaxed text-ink-200">{v.text}</p>
      {pct !== null && (
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-300">
          The percentage describes agreement on available hardware and system readings. It cannot tell you the probability of a shared device.
          Hashes and network numbers are shown separately.
        </p>
      )}
      {screensDiffer && (
        <p className="mt-3 max-w-3xl rounded-lg border border-ink-700 bg-ink-950/60 px-3 py-2 text-sm text-ink-200">
          The graphics calculations agree but screen dimensions differ. Try comparing both windows on the same monitor.
        </p>
      )}
      <dl className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {facts.map((f) => (
          <div key={f.label} className="rounded-lg border border-ink-800 bg-ink-950/60 px-3 py-2">
            <dt className="text-[11px] uppercase tracking-wider text-ink-300">{f.label}</dt>
            <dd className="mt-0.5 text-sm font-medium text-ink-100">{f.value}</dd>
          </div>
        ))}
      </dl>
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
          <p className="mt-1 max-w-3xl leading-relaxed text-ink-300">{layer.blurb}</p>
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
    if (sim === 1) return <span className={`${pill} bg-signal/10 text-signal`}>Match</span>
    if (sim > 0) return <span className={`${pill} bg-warn/15 text-warn`}>≈ {Math.round(sim * 100)}% match</span>
    return <span className={`${pill} bg-ink-800 text-ink-200`}>Differs</span>
  }
  if (c.strict) return <span className={`${pill} bg-signal/10 text-signal`}>In setup hash</span>
  if (c.weight > 0) return <span className={`${pill} bg-info/10 text-info`}>Compared</span>
  return <span className={`${pill} bg-ink-800/60 text-ink-300`}>Not compared</span>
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
  const showTheirs = comparing && c.weight > 0 && compared?.theirs != null && (state !== 'match' || c.match === 'tokens' || c.match === 'bits')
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
              className={`block text-sm [overflow-wrap:anywhere] ${c.key === null && c.weight > 0 ? 'text-ink-400' : 'text-ink-300'} ${waiting ? 'motion-safe:animate-pulse' : ''}`}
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
            {c.weight > 0 && c.layer !== 'network' && (
              <p className="text-xs text-ink-300">Weight in the overlap calculation when available in both snapshots · {c.weight}</p>
            )}
            {comparing && state === 'skipped' && (
              <ExplainerSection label="In this comparison">
                <p className="max-w-2xl text-sm leading-relaxed text-ink-300">
                  At least one snapshot had no usable reading, so the comparison skipped this attribute.
                </p>
              </ExplainerSection>
            )}
          </div>
        </div>
      </details>
    </li>
  )
}

function Limits({ inputs }: { inputs: number }) {
  return (
    <section className="mt-14" data-limits>
      <h2 className="font-display text-2xl font-semibold">How to read the experiment</h2>
      <p className="mt-2 max-w-3xl leading-relaxed text-ink-300">
        The setup hash combines {inputs || 'a few'} selected readings. The comparison uses more attributes and fixed weights.
        Neither method has been calibrated to identify people or devices.
      </p>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <div className="card p-5">
          <h3 className="font-display font-semibold">How overlap works</h3>
          <p className="mt-2 text-sm leading-relaxed text-ink-300">
            Each shared hardware or system reading contributes its weight times its similarity. We divide the sum by the total weight
            of readings available in both snapshots. A shorter list of fonts or voices can fully overlap a longer one.
          </p>
          <p className="mt-2 text-sm leading-relaxed text-ink-300">
            High overlap starts at {HIGH_OVERLAP * 100}%, partial at {PARTIAL_OVERLAP * 100}%. Lower values show low overlap.
            We leave out the overall label below {MIN_READINGS} comparable readings. These are illustrative cutoffs.
          </p>
        </div>
        <div className="card p-5">
          <h3 className="font-display font-semibold">Why matches can mislead</h3>
          <p className="mt-2 text-sm leading-relaxed text-ink-300">
            Two laptops with similar settings may agree on every measurement. Many devices can also share a network.
            Short hashes can match even when the inputs differ.
          </p>
          <p className="mt-2 text-sm leading-relaxed text-ink-300">
            Conversely, updating a driver, moving a window or enabling privacy protections can change a reading. A missing value may
            reflect a browser restriction or an unavailable API. The link itself can also be edited.
          </p>
        </div>
      </div>
    </section>
  )
}
