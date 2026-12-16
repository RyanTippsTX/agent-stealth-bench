import { Link, createFileRoute } from '@tanstack/react-router'
import { useEffect, useMemo, useRef, useState } from 'react'
import { SiteHeader } from '~/components/SiteHeader'
import { useNewRun } from '~/hooks/useNewRun'
import { SignalExplainer, signalAnchor } from '~/components/SignalExplainer'
import { STATUS_STYLE, StatusPill } from '~/components/Status'
import { collectFingerprint } from '~/probe/fingerprint'
import { createBehaviorRecorder } from '~/probe/behavior'
import { demoBeacon, loadDemoPage } from '~/server/demo.functions'
import {
  SIGNALS,
  SIGNALS_BY_CATEGORY,
  SIGNALS_BY_ID,
  computeRisk,
  type EvaluatedSignal,
  type RiskScore,
  type SignalCategory,
} from '~/lib/signals'
import { BENCHMARK_ONLY_SIGNALS, analyzeLive } from '~/lib/signals/live'
import type { BehaviorData, FingerprintData, ServerRequestData } from '~/lib/probe-types'

/**
 * /signals: a public, noindex page that runs the benchmark's signal registry on the visitor's own
 * session, live. Nothing is stored: the server returns its capture of the request, the browser
 * probes run locally, and everything is evaluated in the page with analyzeLive().
 */
export const Route = createFileRoute('/signals')({
  loader: () => loadDemoPage(),
  staleTime: Infinity,
  shouldReload: false,
  head: () => ({
    meta: [
      { title: 'See what a website sees about you — Agent Stealth Bench' },
      {
        name: 'description',
        content: 'Your own session scored live by the same bot-detection engine Agent Stealth Bench uses to benchmark AI agents.',
      },
      { name: 'robots', content: 'noindex, nofollow' },
    ],
  }),
  component: DemoPage,
})

const VISIBLE_SIGNALS = SIGNALS.filter((s) => !BENCHMARK_ONLY_SIGNALS.has(s.id))

type StageKey = 'request' | 'browser' | 'behavior'
const STAGES: { key: StageKey; step: string; title: string; when: string; blurb: string; categories: SignalCategory[] }[] = [
  {
    key: 'request',
    step: '1',
    title: 'Your request',
    when: 'Before this page even existed',
    blurb:
      'Your browser sent one HTTP request for this page. Before any HTML came back, the server could already read your User-Agent, your other headers and your IP address. These checks are the cheapest a site has, and they catch most crawlers and fetch tools.',
    categories: ['identity', 'network'],
  },
  {
    key: 'browser',
    step: '2',
    title: 'Your browser',
    when: 'The moment JavaScript ran',
    blurb:
      'As soon as the page loaded, a script probed your browser: is it automated, is it headless, does it have a real GPU, does everything it claims agree with the request? This is where headless and cloud browsers usually get caught.',
    categories: ['javascript', 'automation', 'consistency', 'fingerprint'],
  },
  {
    key: 'behavior',
    step: '3',
    title: 'You',
    when: 'Live, while you use this page',
    blurb:
      'Now the page is watching how you use it: mouse paths, clicks, typing rhythm, scrolling, focus. A human hand is messy; automation is too perfect, too fast, or not there at all. Move around and watch these change.',
    categories: ['behavior'],
  },
]
const STAGE_OF = new Map<string, StageKey>(
  STAGES.flatMap((st) => SIGNALS.filter((s) => st.categories.includes(s.category)).map((s) => [s.id, st.key] as const)),
)

/** What the visitor can do to make a behavior signal observable (shown while it's still "not observed"). */
const BEHAVIOR_HINTS: Record<string, string> = {
  event_trust: 'Move, click or type anything. Every event is checked for isTrusted.',
  mouse_presence: 'Click something, like the Submit button in the playground. We check whether your pointer travelled there first.',
  mouse_path: 'Move your mouse around for a second. (Touch screens have no cursor, so this one stays empty on a phone.)',
  click_precision: 'Click the Submit button in the playground.',
  typing_rhythm: 'Type the code into the playground.',
  scroll_behavior: 'Scroll the page.',
  task_timing: 'Submit the playground form.',
  footer_reached: 'Scroll to the bottom of the page.',
}

type Phase = 'ssr' | 'checking' | 'ready'

// One beacon per page load, even when effects run twice (React StrictMode in dev).
let beaconOnce: Promise<ServerRequestData> | null = null
const sendBeacon = () => (beaconOnce ??= demoBeacon())
type DisplaySignal = EvaluatedSignal & { phase: 'pending' | 'waiting' | 'observed' }

function DemoPage() {
  const { page, code, servedAt } = Route.useLoaderData()
  const { start: startTest, busy: startBusy } = useNewRun()

  const [hydrated, setHydrated] = useState(false)
  const [beacon, setBeacon] = useState<ServerRequestData | null>(null)
  const [beaconDone, setBeaconDone] = useState(false)
  const [fingerprint, setFingerprint] = useState<FingerprintData | null>(null)
  const [fpDone, setFpDone] = useState(false)
  const [pixels, setPixels] = useState<string[]>([])
  const [behavior, setBehavior] = useState<BehaviorData | null>(null)
  const [feed, setFeed] = useState<FeedItem[]>([])
  const recorderRef = useRef<ReturnType<typeof createBehaviorRecorder> | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const footerRef = useRef<HTMLElement>(null)
  const panelRef = useRef<HTMLElement>(null)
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

  // Phones: the bottom score bar hides while the full score panel is on screen.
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
    recorderRef.current = rec
    let prev = rec.snapshot()
    setBehavior(prev)
    const id = setInterval(() => {
      if (!rec.isDirty()) return
      const next = rec.snapshot()
      const items = diffFeed(prev, next)
      prev = next
      setBehavior(next)
      if (items.length) setFeed((f) => mergeFeed(f, items))
    }, 120)
    return () => {
      clearInterval(id)
      rec.dispose()
      recorderRef.current = null
    }
  }, [])

  const analysis = useMemo(
    () => analyzeLive({ page, jsRan: hydrated, beacon, pixels, fingerprint, behavior }, servedAt),
    [page, hydrated, beacon, pixels, fingerprint, behavior, servedAt],
  )

  const browserPhase: Phase = !hydrated ? 'ssr' : beaconDone && fpDone ? 'ready' : 'checking'
  const behaviorPhase: Phase = !hydrated || !behavior ? 'ssr' : fpDone ? 'ready' : 'checking'

  const display: DisplaySignal[] = useMemo(() => {
    const pendingText = (ph: Phase) => (ph === 'ssr' ? 'Waiting for JavaScript…' : 'Checking…')
    return analysis.signals
      .filter((s) => !BENCHMARK_ONLY_SIGNALS.has(s.id))
      .map((s): DisplaySignal => {
        const stage = STAGE_OF.get(s.id)
        const ph = stage === 'browser' ? browserPhase : stage === 'behavior' ? behaviorPhase : 'ready'
        if (ph !== 'ready') return { id: s.id, status: 'na', summary: pendingText(ph), phase: 'pending' }
        if (stage === 'behavior' && s.status === 'na' && BEHAVIOR_HINTS[s.id]) return { ...s, phase: 'waiting' }
        return { ...s, phase: 'observed' }
      })
  }, [analysis, browserPhase, behaviorPhase])

  const risk = useMemo(() => computeRisk(display), [display])
  const counts = { pass: 0, warn: 0, fail: 0, info: 0, na: 0 }
  for (const s of display) counts[s.status]++
  const byId = new Map(display.map((s) => [s.id, s]))
  const pending = display.filter((s) => s.phase === 'pending').length
  const interactions = behavior ? behavior.mouse.moves + behavior.clicks.length + behavior.keys.length + behavior.scroll.events : 0

  const clientNav = !page.path.startsWith('/signals')

  return (
    <div className="min-h-screen pb-24 lg:pb-0" data-demo-phase={browserPhase}>
      {/* Subresources a real browser fetches (checked via resource timing; nothing is recorded) */}
      <img src="/api/demo-px/img.gif" alt="" width={1} height={1} className="absolute h-px w-px opacity-0" />
      <noscript dangerouslySetInnerHTML={{ __html: '<img src="/api/demo-px/noscript.gif" alt="" width="1" height="1" style="position:absolute;opacity:0">' }} />
      <div aria-hidden style={{ backgroundImage: 'url(/api/demo-px/css.gif)' }} className="absolute h-px w-px" />

      <SiteHeader />

      <main className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 sm:py-14 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-10 [&>*]:min-w-0">
        <section className="lg:col-start-1">
          <p className="inline-flex items-center gap-2 rounded-full border border-ink-700 bg-ink-900/80 px-3 py-1 text-xs text-ink-300">
            <LiveDot /> Signal explainer · live on your browser · nothing is stored
          </p>
          <h1 className="mt-5 font-display text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl">
            How websites tell <span className="text-signal">bots</span> from people
          </h1>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-ink-300">
            Websites grade every visitor across three layers: the request, the browser, and how the page is used. Below is every signal the
            benchmark measures, explained, and running live on your own session so you can watch it work.
          </p>
          <p className="mt-3 max-w-2xl leading-relaxed text-ink-400">
            {VISIBLE_SIGNALS.length} of the {SIGNALS.length} checks are running on <strong className="text-ink-100">you</strong> right now.
            Move your mouse, scroll, and type in the playground to watch the results change, and open any row to see what it checks and how
            bots get caught by it.
          </p>
          <p className="mt-3 max-w-2xl leading-relaxed text-ink-400">
            Open this page in <code className="rounded bg-ink-800 px-1.5 py-0.5 font-mono text-[0.9em] text-ink-200">curl</code>,
            Playwright, or an agent to watch the score jump.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button type="button" className="btn-primary" data-cta="test-my-ai" disabled={startBusy} onClick={startTest}>
              {startBusy ? 'Starting…' : 'Test my agent'}
            </button>
            <span className="text-sm text-ink-400">This page only demonstrates the signals. A real run sends your AI to its own private page.</span>
          </div>
          {clientNav && (
            <div className="mt-5 rounded-xl border border-warn/40 bg-warn/10 p-4 text-sm text-ink-200" role="status">
              You opened this page from inside the app, so the request the server saw was a data fetch, not a page load.{' '}
              <button type="button" className="font-medium text-signal underline" onClick={() => location.reload()}>
                Reload
              </button>{' '}
              for an accurate first request.
            </div>
          )}
        </section>

        <aside className="lg:col-start-2 lg:row-span-2 lg:row-start-1" aria-label="Live results">
          {/* sticky on desktop: the score always stays in view, the playground scrolls inside when the window is short */}
          <div className="space-y-4 lg:sticky lg:top-20 lg:flex lg:max-h-[calc(100dvh-6rem)] lg:flex-col lg:gap-4 lg:space-y-0">
            <RiskPanel risk={risk} counts={counts} pending={pending} browserPhase={browserPhase} interactions={interactions} panelRef={panelRef} />
            <div className="rounded-2xl lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:[scrollbar-width:thin]">
            <Playground
              code={code}
              behavior={behavior}
              feed={feed}
              inputRef={inputRef}
              onSubmitted={() => {
                const rec = recorderRef.current
                if (!rec) return null
                rec.markSubmit()
                const snap = rec.snapshot()
                setBehavior(snap)
                return snap.submitAt
              }}
            />
            </div>
          </div>
        </aside>

        <div className="space-y-10 lg:col-start-1 lg:row-start-2">
          {STAGES.map((st) => (
            <StageSection key={st.key} stage={st} byId={byId} phase={st.key === 'request' ? 'ready' : st.key === 'browser' ? browserPhase : behaviorPhase} />
          ))}
          <BenchmarkOnly onStart={startTest} busy={startBusy} />
          <RawData page={page} beacon={beacon} fingerprint={fingerprint} />
        </div>
      </main>

      <footer ref={footerRef} id="footer" className="border-t border-ink-800 px-4 py-12 text-center">
        <p className="font-display text-lg font-semibold">You reached the bottom. ✓</p>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-ink-400">
          AI agents get the same checks, plus a small task to complete, on a private page. The benchmark records which ones each
          agent + tool combination trips.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <Link to="/" className="btn-primary">How the benchmark works</Link>
        </div>
      </footer>

      <MobileRiskBar risk={risk} counts={counts} pending={pending} hidden={panelInView} />
    </div>
  )
}

function LiveDot() {
  return (
    <span className="relative inline-flex h-2 w-2 shrink-0" aria-hidden>
      <span className="absolute inline-flex h-full w-full rounded-full bg-signal opacity-70 motion-safe:animate-ping" />
      <span className="relative inline-flex h-2 w-2 rounded-full bg-signal" />
    </span>
  )
}

const riskColor = (score: number | null) =>
  score === null ? 'text-ink-500' : score < 12 ? 'text-pass' : score < 30 ? 'text-warn' : 'text-fail'
const riskBar = (score: number | null) =>
  score === null ? 'bg-ink-600' : score < 12 ? 'bg-pass' : score < 30 ? 'bg-warn' : 'bg-fail'

type Counts = Record<'pass' | 'warn' | 'fail' | 'info' | 'na', number>

function RiskPanel({
  risk,
  counts,
  pending,
  browserPhase,
  interactions,
  panelRef,
}: {
  risk: RiskScore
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
  return (
    <section ref={panelRef} className="card shrink-0 p-5" data-risk-panel aria-live="polite">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-400">Your bot risk score</h2>
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-signal">
          <LiveDot /> LIVE
        </span>
      </div>
      <div className="mt-2 flex items-baseline gap-3">
        <span className={`font-display text-5xl font-semibold tabular-nums ${riskColor(risk.score)}`} data-risk-score={risk.score ?? ''}>
          {risk.score ?? '—'}
        </span>
        <span className="text-lg text-ink-500">/100</span>
        <span className={`ml-auto text-right text-sm font-medium ${riskColor(risk.score)}`}>{risk.label}</span>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-ink-800" aria-hidden>
        <div className={`h-full rounded-full transition-all duration-500 ${riskBar(risk.score)}`} style={{ width: `${Math.max(2, risk.score ?? 0)}%` }} />
      </div>
      <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs">
        {(['pass', 'warn', 'fail'] as const).map((k) => (
          <span key={k} className={STATUS_STYLE[k].text} data-count={k}>
            {STATUS_STYLE[k].glyph} {counts[k]} {STATUS_STYLE[k].label.toLowerCase()}
          </span>
        ))}
        <span className="text-ink-500">– {counts.na + counts.info} {pending ? 'pending / not observed' : 'not observed / info'}</span>
      </div>

      <div className="mt-4 border-t border-ink-800 pt-3">
        <div className="text-xs font-medium text-ink-300">What looks automated</div>
        {risk.contributions.length ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {risk.contributions.map((c) => (
              <a
                key={c.id}
                href={`#sig-${c.id}`}
                className={`rounded-md px-2 py-1 text-xs ${c.status === 'fail' ? 'bg-fail/15 text-fail' : 'bg-warn/15 text-warn'}`}
              >
                {c.name} +{c.points}
              </a>
            ))}
          </div>
        ) : (
          <p className="mt-1 text-sm text-pass">Nothing so far. You look like a person.</p>
        )}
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
      <details className="mt-3 text-xs text-ink-500">
        <summary className="cursor-pointer hover:text-ink-300">How is this scored?</summary>
        <p className="mt-1 leading-relaxed">
          Same formula as the benchmark: a fail adds the signal's weight (1–5), a warn half, out of everything observed so far. One
          decisive tell (a bot User-Agent, webdriver, automation globals, synthetic events) floors it at 60.
        </p>
      </details>
    </section>
  )
}

function MobileRiskBar({ risk, counts, pending, hidden }: { risk: RiskScore; counts: Counts; pending: number; hidden: boolean }) {
  return (
    <div
      aria-hidden={hidden}
      inert={hidden}
      className={`fixed inset-x-0 bottom-0 z-20 transition-transform duration-300 ${hidden ? 'translate-y-full' : 'translate-y-0'} border-t border-ink-700 bg-ink-950/90 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur lg:hidden`}
      data-mobile-risk-bar={hidden ? 'hidden' : 'shown'}
    >
      <div className="mx-auto flex max-w-7xl items-center gap-3">
        <LiveDot />
        <span className={`font-display text-2xl font-semibold tabular-nums ${riskColor(risk.score)}`}>{risk.score ?? '—'}</span>
        <div className="min-w-0 flex-1 leading-tight">
          <div className={`truncate text-sm font-medium ${riskColor(risk.score)}`}>{risk.label}</div>
          <div className="truncate text-xs text-ink-500">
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
        <span className="text-xs text-ink-500">recorded by the benchmark's probe</span>
      </div>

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
            <span className="w-12 shrink-0 text-right tabular-nums text-ink-600">{(f.t / 1000).toFixed(1)}s</span>
            <span className={`min-w-0 truncate ${f.synthetic ? 'text-fail' : 'text-ink-300'}`}>
              {f.text}
              {f.count > 1 && <span className="text-ink-500"> ×{f.count}</span>}
            </span>
          </li>
        ))}
      </ol>

      <form
        noValidate
        className="mt-3 border-t border-ink-800 pt-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (value.trim().toUpperCase() !== code) {
            setResult({ ok: false, text: 'Not quite. Type the code shown above.' })
            return
          }
          const at = onSubmitted()
          setResult({
            ok: true,
            text: `Submitted ${at != null ? `${(at / 1000).toFixed(1)} s` : ''} after the page loaded. Check "Typing rhythm", "Click lands off-center" and "Time to complete".`,
          })
        }}
      >
        <label htmlFor="demo-input" className="text-sm text-ink-300">
          The agents' task in miniature: type <span className="font-mono font-semibold tracking-widest text-signal" data-demo-code>{code}</span> and submit.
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

      <details className="mt-3 text-xs text-ink-400">
        <summary className="cursor-pointer text-ink-300 hover:text-ink-100">Want to look like a bot?</summary>
        <p className="mt-2 leading-relaxed">
          Open your browser's DevTools console and run{' '}
          <code className="break-all rounded bg-ink-950 px-1 py-0.5 text-ink-200">document.querySelector('#demo-submit').click()</code>. That is how
          many DOM-based agents click. Watch <em>Trusted input events</em> and <em>Click lands off-center</em> turn red.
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
        <span className="truncate">{pts.length > 1 ? 'Your mouse path, as this page recorded it' : 'Move your mouse: your path appears here'}</span>
        {behavior && behavior.clicks.length > 0 && <span className="shrink-0 text-warn">○ clicks</span>}
      </div>
    </div>
  )
}

// ---- Signal sections ----

/** Signals the demo can't measure: they need the task on a run's private page. */
function BenchmarkOnly({ onStart, busy }: { onStart: () => void; busy: boolean }) {
  const sigs = SIGNALS.filter((s) => BENCHMARK_ONLY_SIGNALS.has(s.id))
  if (!sigs.length) return null
  return (
    <section id="stage-benchmark" className="scroll-mt-20" data-stage="benchmark-only">
      <div className="flex items-start gap-3">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-ink-600 font-mono text-sm text-ink-400">+</span>
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wider text-ink-500">Only in a real run</p>
          <h2 className="font-display text-2xl font-semibold">The task</h2>
          <p className="mt-1 max-w-3xl leading-relaxed text-ink-400">
            A run gives your AI a small task on its own private page and records how far it got and how it submitted. This
            page can't measure that: start a run to see these.
          </p>
        </div>
      </div>
      <div className="card mt-5 overflow-hidden">
        <ul className="divide-y divide-ink-800">
          {sigs.map((s) => (
            <li key={s.id} id={signalAnchor(s.id)} data-signal={s.id} data-status="benchmark-only" className="scroll-mt-20 px-4 py-4 sm:px-5">
              <SignalExplainer def={s} showCategory={false} />
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-3 border-t border-ink-800 bg-ink-850 px-4 py-3 sm:px-5">
          <button type="button" className="btn-primary" data-cta="benchmark-only-run" disabled={busy} onClick={onStart}>
            {busy ? 'Starting…' : 'Test my agent'}
          </button>
          <span className="text-sm text-ink-400">Get a prompt for your AI and see every signal, including these.</span>
        </div>
      </div>
    </section>
  )
}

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
          const sigs = g.signals.filter((s) => !BENCHMARK_ONLY_SIGNALS.has(s.id))
          return (
            <div key={g.category} className="card overflow-hidden">
              <div className="border-b border-ink-700 bg-ink-850 px-4 py-3 sm:px-5">
                <h3 className="font-display font-semibold">{g.label}</h3>
                <p className="text-xs text-ink-400">{g.blurb}</p>
              </div>
              <ul className="divide-y divide-ink-800">
                {sigs.map((s) => (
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
        <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 px-4 py-3 hover:bg-ink-850/60 sm:grid-cols-[7.5rem_minmax(0,1fr)_auto] sm:px-5 [&::-webkit-details-marker]:hidden">
          <span className="order-2 pt-0.5 sm:order-1">
            <span key={status} className="inline-block rounded-full motion-safe:animate-flash">
              <LivePill result={result} />
            </span>
          </span>
          <span className="order-1 min-w-0 sm:order-2">
            <span className="block font-medium">{def.name}</span>
            <span className="block text-sm text-ink-400 [overflow-wrap:anywhere]" data-signal-summary>
              {hint ? <span className="text-ink-300">{hint}</span> : (result?.summary ?? 'Checking…')}
            </span>
          </span>
          <span className="order-3 hidden pt-1 text-xs text-ink-500 transition-transform group-open:rotate-90 sm:block" aria-hidden>
            ▸
          </span>
        </summary>
        <div className="grid gap-4 px-4 pb-5 sm:px-5 sm:pl-[calc(7.5rem+2rem)]">
          <div className="rounded-lg border border-ink-800 bg-ink-950/70 p-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-signal">In your browser right now</div>
            <p className="mt-1 text-sm text-ink-200 [overflow-wrap:anywhere]">
              {phase === 'observed' ? result!.summary : phase === 'waiting' ? `Not observed yet. ${hint}` : 'Still being measured…'}
            </p>
            {phase === 'observed' && result?.evidence && <Evidence evidence={result.evidence} />}
          </div>
          <SignalExplainer def={def} showTitle={false} />
        </div>
      </details>
    </li>
  )
}

function fmt(v: unknown): string {
  if (v === null || v === undefined) return '—'
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  if (Array.isArray(v) && v.every((x) => typeof x !== 'object' || x === null)) return v.length ? v.join(', ') : '(none)'
  const s = JSON.stringify(v)
  return s.length > 400 ? `${s.slice(0, 400)}…` : s
}

function Evidence({ evidence }: { evidence: Record<string, unknown> }) {
  const entries = Object.entries(evidence)
  if (!entries.length) return null
  return (
    <dl className="mt-2 grid gap-x-3 gap-y-1 font-mono text-[11px] sm:grid-cols-[auto_minmax(0,1fr)]">
      {entries.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink-500">{k}</dt>
          <dd className="mb-1 text-ink-300 [overflow-wrap:anywhere] sm:mb-0">{fmt(v)}</dd>
        </div>
      ))}
    </dl>
  )
}

function RawData({ page, beacon, fingerprint }: { page: ServerRequestData; beacon: ServerRequestData | null; fingerprint: FingerprintData | null }) {
  const intel = page.ipIntel
  return (
    <section className="card p-5" data-raw-data>
      <h2 className="font-display text-xl font-semibold">The raw data</h2>
      <p className="mt-1 text-sm leading-relaxed text-ink-400">
        Nothing on this page is saved. The server captured your request only to send it back to this page, and looked your IP up in a
        public IP-reputation service (ip-api.com, falling back to ipapi.is) to classify the network. Everything else was measured and
        scored in your browser.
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
    </section>
  )
}
