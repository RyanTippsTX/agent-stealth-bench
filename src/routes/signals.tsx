import { Link, createFileRoute } from '@tanstack/react-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import { SiteFooter, SiteHeader } from '~/components/SiteHeader'
import { SignalExplainer, WeightTag, signalAnchor } from '~/components/SignalExplainer'
import { EvidenceBox } from '~/components/Evidence'
import { onSummaryClick } from '~/lib/expand'
import { ObservedLabel, STATUS_STYLE, StatusPill } from '~/components/Status'
import { ResultLadder, ResultMethod, ResultReasons, ResultScale, TONE_STYLE, verdictTone } from '~/components/Result'
import { collectFingerprint } from '~/probe/fingerprint'
import { createBehaviorRecorder } from '~/probe/behavior'
import { OptionalNetworkCheck } from '~/components/OptionalNetworkCheck'
import { demoBeacon, loadDemoPage } from '~/server/demo.functions'
import {
  SIGNALS,
  SCORED_SIGNAL_COUNT,
  isScoredCheck,
  SIGNALS_BY_CATEGORY,
  SIGNALS_BY_ID,
  computeVerdict,
  type EvaluatedSignal,
  type Verdict,
  type SignalCategory,
} from '~/lib/signals'
import { analyzeLive } from '~/lib/signals/live'
import type { BehaviorData, FingerprintData, ServerRequestData, WebRtcData } from '~/lib/probe-types'

/**
 * /signals: a public, noindex page that runs the benchmark's signal registry on the visitor's own
 * session. The server may cache network lookups. Browser readings and live analysis stay in the
 * page, and this demo creates no run or run events.
 */
export const Route = createFileRoute('/signals')({
  loader: () => loadDemoPage(),
  preload: false,
  staleTime: Infinity,
  shouldReload: false,
  head: () => ({
    meta: [
      { title: 'Live signal playground — Agent Stealth Bench' },
      {
        name: 'description',
        content: 'Explore request headers, browser settings and input events. See how the benchmark evaluates the readings it gets from this visit.',
      },
      { name: 'robots', content: 'noindex, nofollow' },
    ],
  }),
  component: DemoPage,
})

type StageKey = 'request' | 'browser' | 'behavior'
const STAGES: { key: StageKey; step: string; title: string; when: string; blurb: string; categories: SignalCategory[] }[] = [
  {
    key: 'request',
    step: '1',
    title: 'Your request',
    when: 'When the page loaded',
    blurb:
      'The server sees your IP address and the headers your browser sends. Expand a check to see which details it used.',
    categories: ['identity', 'network'],
  },
  {
    key: 'browser',
    step: '2',
    title: 'Your browser',
    when: 'When JavaScript ran',
    blurb:
      'This page reads browser settings, graphics capabilities and automation indicators. Privacy tools, extensions and browser versions can all change the readings.',
    categories: ['javascript', 'automation', 'consistency', 'fingerprint'],
  },
  {
    key: 'behavior',
    step: '3',
    title: 'Your behavior',
    when: 'Live, while you use this page',
    blurb:
      'Try the playground with a pointer, keyboard or touch screen. Each input method produces different events. Checks that need the full benchmark task stay empty here.',
    categories: ['behavior', 'challenge'],
  },
]
const STAGE_OF = new Map<string, StageKey>(
  STAGES.flatMap((st) => SIGNALS.filter((s) => st.categories.includes(s.category)).map((s) => [s.id, st.key] as const)),
)

/** These two readings are off until the visitor activates the network check. */
const WEBRTC_SIGNALS = new Set(['webrtc_address', 'webrtc_available'])

/** What the visitor can do to make a behavior signal observable (shown while it's still "not observed"). */
const BEHAVIOR_HINTS: Record<string, string> = {
  event_trust: 'Move, click or type anything. Every event is checked for isTrusted.',
  mouse_presence: 'Click something, like the Submit button in the playground. We check whether your pointer travelled there first.',
  mouse_path: 'Move your mouse around for a second. (Touch screens have no cursor, so this one stays empty on a phone.)',
  click_precision: 'Click the Submit button in the playground.',
  pointer_press: 'Click anything with a mouse or trackpad.',
  typing_rhythm: 'Type the code into the playground.',
  key_dwell: 'Type the code into the playground (a physical keyboard is needed).',
  scroll_behavior: 'Scroll the page.',
  task_timing: 'Submit the playground form.',
}

type Phase = 'ssr' | 'checking' | 'ready'

// One beacon per page load, even when effects run twice (React StrictMode in dev).
let beaconOnce: Promise<ServerRequestData> | null = null
const sendBeacon = () => (beaconOnce ??= demoBeacon())
type DisplaySignal = EvaluatedSignal & { phase: 'pending' | 'waiting' | 'observed' }

function DemoPage() {
  const { page, code, servedAt } = Route.useLoaderData()

  const [hydrated, setHydrated] = useState(false)
  const [beacon, setBeacon] = useState<ServerRequestData | null>(null)
  const [beaconDone, setBeaconDone] = useState(false)
  const [fingerprint, setFingerprint] = useState<FingerprintData | null>(null)
  const [fpDone, setFpDone] = useState(false)
  const [rtc, setRtc] = useState<'off' | 'checking' | WebRtcData | null>('off')
  const webrtc = typeof rtc === 'string' ? null : rtc
  const [pixels, setPixels] = useState<string[]>([])
  const [behavior, setBehavior] = useState<BehaviorData | null>(null)
  const [feed, setFeed] = useState<FeedItem[]>([])
  const submitReading = useRef<(() => number | null) | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const footerRef = useRef<HTMLElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const sideRef = useRef<HTMLDivElement>(null)
  const sideMore = useHasMoreBelow(sideRef)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const rawEndRef = useRef<HTMLDivElement>(null)
  useSnapColumnOnSight(sideRef, titleRef, rawEndRef)
  const [panelInView, setPanelInView] = useState(true)

  // JS ran: send the beacon, probe the environment and watch which subresources loaded.
  useEffect(() => {
    let live = true
    setHydrated(true)
    sendBeacon()
      .then((r) => live && setBeacon(r))
      .catch(() => undefined)
      .finally(() => live && setBeaconDone(true))
    collectFingerprint()
      .then((fp) => live && setFingerprint(fp))
      .catch(() => undefined)
      .finally(() => live && setFpDone(true))
    let po: PerformanceObserver | null = null
    try {
      po = new PerformanceObserver((list) => {
        const found = list
          .getEntries()
          .map((e) => e.name.match(/\/api\/demo-px\/(\w+)\.gif/)?.[1])
          .filter((v): v is string => !!v)
        if (found.length) setPixels((prev) => Array.from(new Set([...prev, ...found])).sort())
      })
      po.observe({ type: 'resource', buffered: true })
    } catch {}
    return () => {
      live = false
      po?.disconnect()
    }
  }, [])

  // Phones: the bottom result bar hides while the full result panel is on screen.
  useEffect(() => {
    const el = panelRef.current
    if (!el || !('IntersectionObserver' in window)) return
    const io = new IntersectionObserver(([en]) => setPanelInView(en.isIntersecting))
    io.observe(el)
    return () => io.disconnect()
  }, [])

  // Behavior: the benchmark's own recorder, snapshotted whenever something happened.
  useEffect(() => {
    const rec = createBehaviorRecorder({ footer: footerRef.current, taskInput: inputRef.current })
    let prev = rec.snapshot()
    setBehavior(prev)
    const update = () => {
      const next = rec.snapshot()
      const items = diffFeed(prev, next)
      prev = next
      setBehavior(next)
      if (items.length) setFeed((f) => mergeFeed(f, items))
      return next
    }
    // Snapshot the input and the submit together. A separate snapshot would clear the dirty flag
    // and leave the last click or key out of the event feed until another input arrived.
    submitReading.current = () => {
      rec.markSubmit()
      return update().submitAt
    }
    const id = setInterval(() => {
      if (rec.isDirty()) update()
    }, 120)
    return () => {
      clearInterval(id)
      rec.dispose()
      submitReading.current = null
    }
  }, [])

  const analysis = useMemo(
    () => analyzeLive({ page, jsRan: hydrated, beacon, pixels, fingerprint, behavior, webrtc }, servedAt),
    [page, hydrated, beacon, pixels, fingerprint, behavior, webrtc, servedAt],
  )

  const browserPhase: Phase = !hydrated ? 'ssr' : beaconDone && fpDone ? 'ready' : 'checking'
  const behaviorPhase: Phase = !hydrated || !behavior ? 'ssr' : fpDone ? 'ready' : 'checking'

  const display: DisplaySignal[] = useMemo(() => {
    const pendingText = (ph: Phase) => (ph === 'ssr' ? 'Waiting for JavaScript…' : 'Checking…')
    return analysis.signals.map((s): DisplaySignal => {
      const stage = STAGE_OF.get(s.id)
      let ph = stage === 'browser' ? browserPhase : stage === 'behavior' ? behaviorPhase : 'ready'
      if (WEBRTC_SIGNALS.has(s.id)) {
        if (rtc === 'off' || rtc === null)
          return { id: s.id, status: 'na', summary: rtc === 'off' ? 'Optional WebRTC check is off. No points added.' : 'WebRTC reading unavailable. No points added.', phase: 'observed' }
        if (rtc === 'checking') ph = 'checking'
      }
      if (ph !== 'ready') return { id: s.id, status: 'na', summary: pendingText(ph), phase: 'pending' }
      if (stage === 'behavior' && s.status === 'na' && BEHAVIOR_HINTS[s.id]) return { ...s, phase: 'waiting' }
      return { ...s, phase: 'observed' }
    })
  }, [analysis, browserPhase, behaviorPhase, rtc])

  const verdict = useMemo(() => computeVerdict(display), [display])
  // Only scored pass / warn / fail readings belong in the coverage totals.
  const counts = { pass: verdict.measured - verdict.flags.length, warn: 0, fail: 0 }
  for (const flag of verdict.flags) counts[flag.status]++
  const byId = new Map(display.map((s) => [s.id, s]))
  const pending = display.filter((s) => s.phase === 'pending' && isScoredCheck(SIGNALS_BY_ID[s.id])).length
  const interactions = behavior ? behavior.mouse.moves + behavior.clicks.length + behavior.keys.length + behavior.scroll.events : 0

  const clientNav = !page.path.startsWith('/signals')

  return (
    <div className="min-h-screen pb-24 lg:pb-0" data-demo-phase={browserPhase}>
      {/* Resource timing tells the demo which subresources loaded */}
      <img src="/api/demo-px/img.gif" alt="" width={1} height={1} className="absolute h-px w-px opacity-0" />
      <noscript dangerouslySetInnerHTML={{ __html: '<img src="/api/demo-px/noscript.gif" alt="" width="1" height="1" style="position:absolute;opacity:0">' }} />
      <div aria-hidden style={{ backgroundImage: 'url(/api/demo-px/css.gif)' }} className="absolute h-px w-px" />

      <SiteHeader />

      <main className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 sm:py-14 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-10 [&>*]:min-w-0">
        <section className="lg:col-start-1">
          <p className="inline-flex items-center gap-2 rounded-full border border-ink-700 bg-ink-900/80 px-3 py-1 text-xs text-ink-300">
            <LiveDot /> Live signal playground
          </p>
          <h1 ref={titleRef} className="mt-5 font-display text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl">
            What your <span className="text-signal">browser reveals</span>
          </h1>
          <p className="mt-4 max-w-2xl text-lg leading-relaxed text-ink-200">
            Move your pointer, scroll or type the code in the playground. Watch the readings change as you interact.
            These checks can’t identify who is using the browser or predict how another site will respond.
          </p>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-300">
            Browser and input readings stay in this tab. The server sees request headers and may look up and cache your IP address.
            This demo creates no dashboard run.{' '}
            <a href="/privacy" data-privacy-control className="text-signal underline underline-offset-2">Privacy details</a>
          </p>
          {clientNav && (
            <div className="mt-5 rounded-xl border border-warn/40 bg-warn/10 p-4 text-sm text-ink-200" role="status">
              The server saw an in-app request for data.{' '}
              <button type="button" className="font-medium text-signal underline" onClick={() => location.reload()}>
                Reload
              </button>{' '}
              to inspect a full page request.
            </div>
          )}
        </section>

        <aside className="lg:col-start-2 lg:row-span-2 lg:row-start-1" aria-label="Live results">
          {/* desktop: a window-height column pinned to the top that scrolls on its own when the cards don't fit.
              It reaches up to the top of the window (-mt/pt keep the cards where they'd be), so it's pinned from
              the first pixel; cards scrolled up slide behind the header. At the end of the page the column's
              grid cell ends and the whole column slides up with the page (plain sticky, no JS). */}
          <div ref={sideRef} data-more={sideMore || undefined} className="space-y-4 lg:sticky lg:top-0 lg:-mt-28 lg:max-h-dvh lg:overflow-y-auto lg:data-more:[mask-image:linear-gradient(to_bottom,black_calc(100%-4rem),transparent)] lg:pb-4 lg:pt-28 lg:[scrollbar-width:none] lg:[&::-webkit-scrollbar]:hidden">
            <Playground
              code={code}
              behavior={behavior}
              feed={feed}
              inputRef={inputRef}
              onSubmitted={() => submitReading.current?.() ?? null}
            />
            <ResultPanel verdict={verdict} counts={counts} pending={pending} browserPhase={browserPhase} interactions={interactions} panelRef={panelRef} />
          </div>
        </aside>

        <div className="space-y-10 lg:col-start-1 lg:row-start-2">
          <div className="card p-4 sm:p-5">
            <OptionalNetworkCheck scope="demo" onStart={() => setRtc('checking')} onReading={setRtc} />
          </div>
          {STAGES.map((st) => (
            <StageSection key={st.key} stage={st} byId={byId} phase={st.key === 'request' ? 'ready' : st.key === 'browser' ? browserPhase : behaviorPhase} />
          ))}
          <RawData page={page} beacon={beacon} fingerprint={fingerprint} endRef={rawEndRef} />
        </div>
        <section ref={footerRef} id="footer" className="mt-8 border-t border-ink-800 px-4 pt-10 text-center lg:col-span-full">
          <p className="mx-auto max-w-xl text-ink-300">A dashboard run adds a task and saves the readings for the run creator.</p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <Link to="/dashboard" className="btn-primary" data-cta="test-my-ai">Test my agent</Link>
          </div>
        </section>
      </main>
      <SiteFooter />

      <MobileResultBar verdict={verdict} counts={counts} pending={pending} hidden={panelInView} />
    </div>
  )
}

/**
 * Desktop side column: when the page title comes into view, smoothly scroll the column to its top (the
 * playground). At the end of the raw data, show the observed results.
 * One nudge each time the element enters the visible area (below the header); after that the column is
 * the visitor's to scroll.
 */
function useSnapColumnOnSight(
  ref: React.RefObject<HTMLElement | null>,
  topMarker: React.RefObject<HTMLElement | null>,
  bottomMarker: React.RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    const el = ref.current
    const top = topMarker.current
    const bottom = bottomMarker.current
    if (!el || !top || !bottom || !('IntersectionObserver' in window)) return
    const seen = new Map<Element, boolean>()
    const io = new IntersectionObserver(
      (entries) => {
        for (const en of entries) {
          const was = seen.get(en.target) ?? false
          seen.set(en.target, en.isIntersecting)
          if (!en.isIntersecting || was || getComputedStyle(el).position !== 'sticky') continue
          el.scrollTo({ top: en.target === top ? 0 : el.scrollHeight, behavior: 'smooth' })
        }
      },
      { rootMargin: '-57px 0px 0px 0px' }, // the sticky header covers the top 57px
    )
    io.observe(top)
    io.observe(bottom)
    return () => io.disconnect()
  }, [ref, topMarker, bottomMarker])
}

/** True while a scroll container has content below its visible area (drives the side column's bottom fade). */
function useHasMoreBelow(ref: React.RefObject<HTMLElement | null>) {
  const [more, setMore] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 2)
    update()
    el.addEventListener('scroll', update, { passive: true })
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null
    ro?.observe(el)
    for (const child of el.children) ro?.observe(child)
    return () => {
      el.removeEventListener('scroll', update)
      ro?.disconnect()
    }
  }, [ref])
  return more
}

function LiveDot() {
  return (
    <span className="relative inline-flex h-2 w-2 shrink-0" aria-hidden>
      <span className="absolute inline-flex h-full w-full rounded-full bg-signal opacity-70 motion-safe:animate-ping" />
      <span className="relative inline-flex h-2 w-2 rounded-full bg-signal" />
    </span>
  )
}

type Counts = Record<'pass' | 'warn' | 'fail', number>

function ResultPanel({
  verdict,
  counts,
  pending,
  browserPhase,
  interactions,
  panelRef,
}: {
  verdict: Verdict
  counts: Counts
  pending: number
  browserPhase: Phase
  interactions: number
  panelRef: React.RefObject<HTMLElement | null>
}) {
  const layers: { label: string; state: string; done: boolean }[] = [
    { label: 'Request', state: 'captured by the server', done: true },
    {
      label: 'Browser',
      state: browserPhase === 'ready' ? 'probed' : browserPhase === 'ssr' ? 'waiting for JavaScript' : 'probing…',
      done: browserPhase === 'ready',
    },
    { label: 'Behavior', state: interactions ? `${interactions.toLocaleString()} events so far` : 'waiting for you', done: interactions > 0 },
  ]
  const tone = TONE_STYLE[verdictTone(verdict)]
  return (
    <section ref={panelRef} className="card shrink-0 p-5" data-result-panel>
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold">Observed signals</h2>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-signal">
          <LiveDot /> Live
        </span>
      </div>
      <p className="mt-2 font-medium tabular-nums text-ink-100" data-score-coverage={verdict.measured} aria-live="polite">
        {verdict.measured} of {SCORED_SIGNAL_COUNT} checks scored
      </p>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm">
        {(['pass', 'warn', 'fail'] as const).map((k) => (
          <span key={k} className={STATUS_STYLE[k].text} data-count={k}>
            {STATUS_STYLE[k].glyph} {counts[k]} {STATUS_STYLE[k].label.toLowerCase()}
          </span>
        ))}
        {pending > 0 && <span className="text-ink-300">{pending} checking</span>}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-ink-300">
        Missing and informational readings add no points. Some checks apply only to the full task.
      </p>

      <div className="mt-4 border-t border-ink-800 pt-3" data-result-level={verdict.level ?? ''}>
        <p className={`font-medium ${tone.text}`}>{verdict.label}</p>
        {verdict.flags.length ? (
          <div className="mt-2">
            <ResultReasons verdict={verdict} />
          </div>
        ) : (
          <p className="mt-1 text-sm text-ink-300">No scored warnings or failures so far.</p>
        )}
        <p className="mt-2 text-sm text-ink-300" data-result-score={verdict.score ?? ''}>
          Experimental Stealth Score <span className="font-mono tabular-nums text-ink-200">{verdict.score === null ? '—' : `${verdict.score}/100`}</span>
        </p>
      </div>

      <ul className="mt-4 grid gap-1 border-t border-ink-800 pt-3 text-sm">
        {layers.map((l) => (
          <li key={l.label} className="flex items-center gap-2">
            <span
              className={`grid h-4 w-4 shrink-0 place-items-center rounded text-[9px] font-bold ${l.done ? 'bg-pass/15 text-pass' : 'bg-ink-800 text-ink-400 motion-safe:animate-pulse'}`}
              aria-hidden
            >
              {l.done ? '✓' : '…'}
            </span>
            <span className="text-ink-200">{l.label}</span>
            <span className="min-w-0 truncate text-ink-500">{l.state}</span>
          </li>
        ))}
      </ul>
      <details className="mt-3 text-xs text-ink-300">
        <summary className="cursor-pointer hover:text-ink-100">How the rules work</summary>
        <p className="mt-2 leading-relaxed">
          Higher scores reflect fewer weighted flags under these rules. The score does not estimate a probability.{' '}
          <a className="text-signal underline underline-offset-2" href="/methodology">Read the methodology</a>
        </p>
        <div className="mt-2">
          <ResultLadder verdict={verdict} />
        </div>
        <ResultMethod className="mt-3 leading-relaxed" />
        <div className="mt-3">
          <ResultScale current={verdict.level} />
        </div>
      </details>
    </section>
  )
}

function MobileResultBar({ verdict, counts, pending, hidden }: { verdict: Verdict; counts: Counts; pending: number; hidden: boolean }) {
  return (
    <div
      aria-hidden={hidden}
      inert={hidden}
      className={`fixed inset-x-0 bottom-0 z-20 transition-transform duration-300 ${hidden ? 'translate-y-full' : 'translate-y-0'} border-t border-ink-700 bg-ink-950/90 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur lg:hidden`}
      data-mobile-result-bar={hidden ? 'hidden' : 'shown'}
    >
      <div className="mx-auto flex max-w-7xl items-center gap-3">
        <LiveDot />
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-sm font-medium tabular-nums text-ink-100">{verdict.measured} of {SCORED_SIGNAL_COUNT} checks scored</div>
          <div className="truncate text-xs text-ink-300">
            {counts.pass} pass · {counts.warn} warn · {counts.fail} fail{pending ? ` · ${pending} checking` : ''}
          </div>
        </div>
        <a href="#playground" className="btn-ghost shrink-0 py-1.5 text-xs">Playground</a>
      </div>
    </div>
  )
}

// ---- Playground: live behavior readout + the benchmark task in miniature ----

interface FeedItem {
  id: number
  kind: string
  text: string
  count: number
  t: number
  synthetic: boolean
}
let feedSeq = 0

function diffFeed(prev: BehaviorData, next: BehaviorData): Omit<FeedItem, 'id' | 'count'>[] {
  const out: Omit<FeedItem, 'id' | 'count'>[] = []
  const t = next.elapsedMs
  const untrusted = (d: BehaviorData) => Object.values(d.untrusted ?? {}).reduce((a, n) => a + n, 0)
  const newSynthetic = untrusted(next) > untrusted(prev)
  for (const c of next.clicks.slice(prev.clicks.length)) {
    const off = c.dx !== null && c.dy !== null ? `${Math.hypot(c.dx, c.dy).toFixed(1)}px from its centre` : 'no target box'
    out.push({
      kind: 'click',
      text: `${c.isTrusted ? 'click' : 'synthetic click'} on ${c.target} · ${off} · ${c.movesBefore} moves in the second before`,
      t,
      synthetic: !c.isTrusted,
    })
  }
  const keys = next.keys.filter((k) => k.type === 'down').length - prev.keys.filter((k) => k.type === 'down').length
  if (keys > 0) out.push({ kind: 'key', text: 'keystroke', t, synthetic: newSynthetic && next.keys.slice(prev.keys.length).some((k) => !k.isTrusted) })
  if (next.pastes > prev.pastes) out.push({ kind: 'paste', text: 'paste', t, synthetic: false })
  const wheel = next.scroll.wheel - prev.scroll.wheel
  const touch = next.scroll.touchMoves - prev.scroll.touchMoves
  const scrolls = next.scroll.events - prev.scroll.events
  if (scrolls > 0) {
    const via = wheel > 0 ? 'wheel' : touch > 0 ? 'touch' : next.scroll.keyScrolls > prev.scroll.keyScrolls ? 'keyboard' : 'no input behind it'
    out.push({ kind: `scroll-${via}`, text: `scroll (${via})`, t, synthetic: via === 'no input behind it' })
  }
  if (next.mouse.moves > prev.mouse.moves) {
    const syn = next.mouse.untrustedMoves > prev.mouse.untrustedMoves
    out.push({ kind: syn ? 'move-syn' : 'move', text: syn ? 'synthetic mousemove' : 'mousemove', t, synthetic: syn })
  }
  if (next.focus.focus > prev.focus.focus) out.push({ kind: 'focus', text: 'window focused', t, synthetic: false })
  if (next.focus.blur > prev.focus.blur) out.push({ kind: 'blur', text: 'window lost focus', t, synthetic: false })
  return out
}

function mergeFeed(feed: FeedItem[], items: Omit<FeedItem, 'id' | 'count'>[]): FeedItem[] {
  const next = [...feed]
  for (const it of items) {
    const top = next[0]
    // consecutive events of the same kind collapse into one counted line (clicks always get their own)
    if (top && top.kind === it.kind && it.kind !== 'click') next[0] = { ...top, t: it.t, count: top.count + 1 }
    else next.unshift({ ...it, id: ++feedSeq, count: 1 })
  }
  return next.slice(0, 5)
}

function Playground({
  code,
  behavior,
  feed,
  inputRef,
  onSubmitted,
}: {
  code: string
  behavior: BehaviorData | null
  feed: FeedItem[]
  inputRef: React.RefObject<HTMLInputElement | null>
  onSubmitted: () => number | null
}) {
  const [value, setValue] = useState('')
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)
  const b = behavior
  const synthetic = b ? Object.values(b.untrusted ?? {}).reduce((a, n) => a + n, 0) : 0
  const tiles: { label: string; value: number; bad?: boolean }[] = [
    { label: 'Mouse moves', value: b?.mouse.moves ?? 0 },
    { label: 'Clicks', value: b?.clicks.length ?? 0 },
    { label: 'Keystrokes', value: b?.keys.filter((k) => k.type === 'down').length ?? 0 },
    { label: 'Scroll events', value: b?.scroll.events ?? 0 },
    { label: 'Wheel / touch', value: (b?.scroll.wheel ?? 0) + (b?.scroll.touchMoves ?? 0) },
    { label: 'Synthetic', value: synthetic, bad: synthetic > 0 },
  ]

  return (
    <section id="playground" className="card scroll-mt-20 p-5" aria-label="Playground">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display font-semibold">Playground</h2>
        <span className="text-xs text-ink-500">Live in this tab</span>
      </div>

      <form
        noValidate
        className="mt-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (value.trim().toUpperCase() !== code) {
            setResult({ ok: false, text: 'Not quite. Type the code shown above.' })
            return
          }
          const at = onSubmitted()
          setResult({
            ok: true,
            text: `Submitted ${at != null ? `${(at / 1000).toFixed(1)} s` : ''} after the page loaded. See how the timing and input checks changed.`,
          })
        }}
      >
        <label htmlFor="demo-input" className="text-sm text-ink-300">
          Type <span className="font-mono font-semibold tracking-widest text-signal" data-demo-code>{code}</span> and submit.
        </label>
        <div className="mt-2 flex gap-2">
          <input
            ref={inputRef}
            id="demo-input"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            maxLength={12}
            placeholder="Type the code"
            className="input min-w-0 font-mono uppercase tracking-widest"
          />
          <button id="demo-submit" type="submit" className="btn-primary shrink-0">
            Submit
          </button>
        </div>
        {result && (
          <p className={`mt-2 text-sm ${result.ok ? 'text-pass' : 'text-warn'}`} role="status">
            {result.ok ? '✓ ' : ''}
            {result.text}
          </p>
        )}
      </form>

      <MouseTrail behavior={b} />

      <div className="mt-3 grid grid-cols-3 gap-1.5">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-lg border border-ink-800 bg-ink-950/60 px-2 py-1.5" data-tile={t.label}>
            <div key={t.value} className={`rounded font-mono text-lg font-medium tabular-nums ${t.bad ? 'text-fail' : 'text-ink-100'} ${t.value ? 'motion-safe:animate-flash' : ''}`}>
              {t.value.toLocaleString()}
            </div>
            <div className="truncate text-[11px] text-ink-500">{t.label}</div>
          </div>
        ))}
      </div>

      <ol className="mt-3 h-[6.75rem] space-y-0.5 overflow-hidden font-mono text-[11px] leading-5" aria-label="Recent events" data-feed>
        {feed.length === 0 && <li className="text-ink-500">Waiting for your first move…</li>}
        {feed.map((f) => (
          <li key={f.id} className="flex gap-2">
            <span className="w-12 shrink-0 text-right tabular-nums text-ink-400">{(f.t / 1000).toFixed(1)}s</span>
            <span className={`min-w-0 truncate ${f.synthetic ? 'text-fail' : 'text-ink-300'}`}>
              {f.text}
              {f.count > 1 && <span className="text-ink-500"> ×{f.count}</span>}
            </span>
          </li>
        ))}
      </ol>

      <details className="mt-3 text-xs text-ink-400">
        <summary className="cursor-pointer text-ink-300 hover:text-ink-100">Try a different input method</summary>
        <p className="mt-2 leading-relaxed">
          Try submitting with Enter, then with a pointer. A keyboard click can have no pointer position. The same person can produce different readings.
        </p>
      </details>
    </section>
  )
}

/** The recorded pointer path (viewport coordinates), drawn in a small box. */
function MouseTrail({ behavior }: { behavior: BehaviorData | null }) {
  const [view, setView] = useState<{ w: number; h: number } | null>(null)
  useEffect(() => {
    const read = () => setView({ w: Math.max(1, window.innerWidth), h: Math.max(1, window.innerHeight) })
    read()
    window.addEventListener('resize', read)
    return () => window.removeEventListener('resize', read)
  }, [])
  const pts = behavior?.mouse.points.slice(-120) ?? []
  const last = pts[pts.length - 1]
  return (
    <div className="relative mt-3 aspect-[16/7] overflow-hidden rounded-xl border border-ink-800 bg-ink-950 grid-bg" data-mouse-trail>
      {view && (
        <svg viewBox={`0 0 ${view.w} ${view.h}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden>
          {pts.length > 1 && (
            <polyline
              points={pts.map((p) => `${p[1]},${p[2]}`).join(' ')}
              fill="none"
              stroke="var(--color-signal)"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              opacity={0.85}
            />
          )}
          {behavior?.clicks.map((c, i) => (
            <circle key={i} cx={c.x} cy={c.y} r={5} fill="none" stroke={c.isTrusted ? 'var(--color-warn)' : 'var(--color-fail)'} strokeWidth={2} vectorEffect="non-scaling-stroke" />
          ))}
          {last && <circle cx={last[1]} cy={last[2]} r={4} fill="var(--color-signal)" vectorEffect="non-scaling-stroke" />}
        </svg>
      )}
      <div className="absolute bottom-1.5 left-2 right-2 flex justify-between gap-2 text-[11px] text-ink-500">
        <span className="truncate">{pts.length > 1 ? 'Your mouse path, as this page recorded it' : 'Tap or move your pointer to see it here'}</span>
        {behavior && behavior.clicks.length > 0 && <span className="shrink-0 text-warn">○ clicks</span>}
      </div>
    </div>
  )
}

// ---- Signal sections ----

function StageSection({
  stage,
  byId,
  phase,
}: {
  stage: (typeof STAGES)[number]
  byId: Map<string, DisplaySignal>
  phase: Phase
}) {
  const groups = SIGNALS_BY_CATEGORY.filter((c) => stage.categories.includes(c.category))
  return (
    <section id={`stage-${stage.key}`} className="scroll-mt-20" data-stage={stage.key}>
      <div className="flex items-start gap-3">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-signal/40 font-mono text-sm text-signal">{stage.step}</span>
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wider text-ink-500">
            {stage.when}
            {phase !== 'ready' && <span className="ml-2 normal-case tracking-normal text-ink-400 motion-safe:animate-pulse">· {phase === 'ssr' ? 'waiting for JavaScript' : 'checking…'}</span>}
          </p>
          <h2 className="font-display text-2xl font-semibold">{stage.title}</h2>
          <p className="mt-1 max-w-3xl leading-relaxed text-ink-400">{stage.blurb}</p>
        </div>
      </div>
      <div className="mt-5 space-y-4">
        {groups.map((g) => {
          return (
            <div key={g.category} className="card overflow-hidden">
              <div className="border-b border-ink-700 bg-ink-850 px-4 py-3 sm:px-5">
                <h3 className="font-display font-semibold">{g.label}</h3>
                <p className="text-xs text-ink-400">{g.blurb}</p>
              </div>
              <ul className="divide-y divide-ink-800">
                {g.signals.map((s) => (
                  <LiveSignalRow key={s.id} id={s.id} result={byId.get(s.id)} />
                ))}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function LivePill({ result }: { result: DisplaySignal | undefined }) {
  if (!result || result.phase === 'pending')
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-ink-800/60 px-2 py-0.5 text-xs font-medium text-ink-400 motion-safe:animate-pulse">
        <span className="h-1.5 w-1.5 rounded-full bg-ink-500" />
        Checking
      </span>
    )
  if (result.phase === 'waiting')
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-signal/10 px-2 py-0.5 text-xs font-medium text-signal">
        <span className="h-1.5 w-1.5 rounded-full bg-signal" />
        Your turn
      </span>
    )
  return <StatusPill status={result.status} />
}

function LiveSignalRow({ id, result }: { id: string; result: DisplaySignal | undefined }) {
  const def = SIGNALS_BY_ID[id]
  const phase = result?.phase ?? 'pending'
  const status = phase === 'observed' ? result!.status : phase
  const hint = phase === 'waiting' ? BEHAVIOR_HINTS[id] : null
  return (
    <li id={signalAnchor(id)} data-signal={id} data-status={status} className="scroll-mt-20">
      <details className="group">
        <summary onClick={onSummaryClick} className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 px-4 py-3 hover:bg-ink-850/60 sm:grid-cols-[7.5rem_minmax(0,1fr)_auto] sm:px-5 [&::-webkit-details-marker]:hidden">
          <span className="order-2 pt-0.5 sm:order-1">
            <span key={status} className="inline-block rounded-full motion-safe:animate-flash">
              <LivePill result={result} />
            </span>
          </span>
          <span className="order-1 min-w-0 sm:order-2">
            <span className="block font-medium">{def.name}</span>
            <span className="block text-sm text-ink-400 [overflow-wrap:anywhere]" data-signal-summary>
              {hint ? (
                <span className="text-ink-300">{hint}</span>
              ) : (
                <>
                  {phase === 'observed' && status !== 'na' && <ObservedLabel />}
                  {result?.summary ?? 'Checking…'}
                </>
              )}
            </span>
          </span>
          <span className="order-3 flex items-center gap-2 pt-1">
            <WeightTag def={def} />
            <span className="hidden text-xs text-ink-500 transition-transform group-open:rotate-90 sm:block" aria-hidden>
              ▸
            </span>
          </span>
        </summary>
        <div data-expand>
          <div className="grid gap-4 px-4 pb-5 sm:px-5 sm:pl-[calc(7.5rem+2rem)]">
            <SignalExplainer
              def={def}
              showTitle={false}
              evidence={phase === 'observed' && <EvidenceBox label="Observed from your visit" evidence={result?.evidence} />}
            />
          </div>
        </div>
      </details>
    </li>
  )
}

function RawData({
  page,
  beacon,
  fingerprint,
  endRef,
}: {
  page: ServerRequestData
  beacon: ServerRequestData | null
  fingerprint: FingerprintData | null
  endRef: React.RefObject<HTMLDivElement | null>
}) {
  const intel = page.ipIntel
  return (
    <section className="card relative p-5" data-raw-data>
      <h2 className="font-display text-xl font-semibold">The raw data</h2>
      <p className="mt-1 text-sm leading-relaxed text-ink-400">
        The server returns request details to this tab. It may send your public IP to ipapi.is over HTTPS and store the response.
        The seven-day cache window controls reuse. Older rows can remain in the database.{' '}
        <a className="text-signal underline underline-offset-2" href="/privacy" data-privacy-control>See what is stored</a>
      </p>
      <dl className="mt-4 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_minmax(0,1fr)]">
        <dt className="text-ink-500">IP address</dt>
        <dd className="font-mono text-ink-200 [overflow-wrap:anywhere]">{page.ip ?? 'not available (local request)'}</dd>
        <dt className="text-ink-500">Network</dt>
        <dd className="text-ink-200 [overflow-wrap:anywhere]">
          {intel?.ok
            ? [intel.company || intel.asnOrg, intel.asn ? `AS${intel.asn}` : null, [intel.city, intel.country].filter(Boolean).join(', ')].filter(Boolean).join(' · ')
            : intel
              ? `lookup failed (${intel.error ?? 'unknown'})`
              : 'not looked up'}
        </dd>
        <dt className="text-ink-500">Second request</dt>
        <dd className="text-ink-200 [overflow-wrap:anywhere]">
          {beacon ? `${beacon.method} from ${beacon.ip ?? 'unknown IP'}, same User-Agent: ${beacon.headers['user-agent'] === page.headers['user-agent'] ? 'yes' : 'no'}` : '—'}
        </dd>
      </dl>
      <details className="mt-4 rounded-lg border border-ink-800 bg-ink-950/50">
        <summary className="cursor-pointer px-3 py-2 text-sm text-ink-200">
          Request headers the server received <span className="text-ink-500">({Object.keys(page.headers).length})</span>
        </summary>
        <div className="overflow-x-auto border-t border-ink-800 p-3">
          <table className="w-full font-mono text-xs">
            <tbody>
              {Object.entries(page.headers).map(([k, v]) => (
                <tr key={k} className="border-b border-ink-800 align-top last:border-0">
                  <td className="whitespace-nowrap py-1.5 pr-4 text-ink-400">{k}</td>
                  <td className="py-1.5 text-ink-200 [overflow-wrap:anywhere]">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <details className="mt-2 rounded-lg border border-ink-800 bg-ink-950/50">
        <summary className="cursor-pointer px-3 py-2 text-sm text-ink-200">Browser environment the script collected</summary>
        <pre className="max-h-96 overflow-auto border-t border-ink-800 p-3 text-[11px] leading-relaxed text-ink-300">
          {fingerprint ? JSON.stringify(fingerprint, null, 2) : 'Not collected yet.'}
        </pre>
      </details>
      {/* marks the card's very bottom edge: the side column snaps to its bottom when this comes into view */}
      <div ref={endRef} aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-px" />
    </section>
  )
}
