import { Link, createFileRoute } from '@tanstack/react-router'
import { Comparison } from '~/components/Comparison'
import { SiteHeader, SiteFooter } from '~/components/SiteHeader'
import { CopyButton } from '~/components/CopyButton'
import { REFERENCES, VIEWS, publicPair, reference, type Pair, type View } from '~/lib/comparison'
import { COMPLETION_LABEL } from '~/lib/run-progress'
import { SIGNALS } from '~/lib/signals'
import { StartRun } from '~/components/StartRun'

type Search = { left?: string; right?: string; view?: View }

export const Route = createFileRoute('/benchmarks')({
  validateSearch: (search): Search => ({
    left: reference(search.left)?.id,
    right: reference(search.right)?.id,
    view: VIEWS.find((v) => v === search.view),
  }),
  head: () => ({ meta: [
    { title: 'Compare real visits — Agent Stealth Bench' },
    { name: 'description', content: 'Explore typing, clicks and slider movement from a human, browser agents and scripts on the same three-step task.' },
  ] }),
  component: Benchmarks,
})

const CASES: { name: string; right: string; view: View }[] = [
  { name: 'Same browser signals', right: 'skydive', view: 'typing' },
  { name: 'Two drags, 6 ms apart', right: 'browser-use-b', view: 'slider' },
  { name: 'Clockwork typing', right: 'grokbot', view: 'typing' },
  { name: 'Little movement before clicks', right: 'chatgpt-a', view: 'mouse' },
]

function Benchmarks() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const pair = publicPair(search.left, search.right)
  const view = search.view ?? 'typing'
  function select({ left, right }: Pair, next: View = view) {
    void navigate({ search: { left: left.id, right: right.id, view: next }, resetScroll: false, replace: true })
  }
  function comparisonLink() {
    // Construct from the allowlist. Never copy unrelated URL parameters or a private dashboard URL.
    const url = new URL('/benchmarks', location.origin)
    url.search = new URLSearchParams({ left: pair.left.id, right: pair.right.id, view }).toString()
    return url.href
  }
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-5xl space-y-8 px-4 py-7 sm:px-6 sm:py-9">
        <header>
          <p className="eyebrow">Public benchmark · Dec 30–31, 2026</p>
          <h1 className="mt-3 font-display text-4xl font-semibold tracking-tight sm:text-5xl">Compare real visits</h1>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-ink-300">
            Compare {SIGNALS.length} signals across {REFERENCES.length} visits. A person, agents and scripts tried the same task with a phrase, a slider and a press-and-hold button.
          </p>
          <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm">
            <a className="text-signal hover:underline" href="#examples">Browse all {REFERENCES.length} examples ↓</a>
            <Link to="/methodology" className="text-ink-200 hover:text-signal">Read the method →</Link>
          </div>
        </header>
        <section id="comparison" className="scroll-mt-20 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-2xl font-semibold">Pick a comparison</h2>
            <CopyButton key={[pair.left.id, pair.right.id, view].join('/')} data-copy-comparison
              label="Copy comparison link" copiedLabel="Link copied ✓" text={comparisonLink} className="btn-ghost text-sm" />
          </div>
          <div className="flex flex-wrap gap-2">
            {CASES.map((c) => (
              <button type="button" key={c.right} data-case={c.right}
                className="cursor-pointer rounded-full border border-ink-600 px-3 py-2 text-xs font-medium text-ink-200 hover:border-signal aria-pressed:border-signal/50 aria-pressed:bg-signal/10 aria-pressed:text-signal sm:text-sm"
                aria-pressed={pair.left.id === 'human-chrome' && c.right === pair.right.id && c.view === view}
                onClick={() => select(publicPair('human-chrome', c.right), c.view)}>
                {c.name}
              </button>
            ))}
          </div>
          <Comparison pair={pair} onPair={select} view={view} onView={(next) => select(pair, next)} />
        </section>
        <section id="examples" className="scroll-mt-20">
          <h2 className="font-display text-2xl font-semibold">All {REFERENCES.length} examples</h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-300">
            Choose a visit for the second column. A and B mark separate runs of the same named tool. The labels come from the tester. The site cannot verify which software controlled a visit.
          </p>
          <div className="mt-4 divide-y divide-ink-800 overflow-hidden rounded-2xl border border-ink-700">
            {REFERENCES.map((r) => (
              <button key={r.id} data-example={r.id} type="button" onClick={() => {
                select({ left: pair.left.id === r.id ? pair.right : pair.left, right: r })
                document.querySelector<HTMLElement>('#comparison')?.scrollIntoView()
                document.querySelector<HTMLElement>('[data-compare=right]')?.focus({ preventScroll: true })
              }} className="grid w-full cursor-pointer grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 bg-ink-900/60 px-4 py-3 text-left hover:bg-ink-800 sm:grid-cols-[minmax(0,1fr)_10rem_12rem_auto]">
                <span className="min-w-0"><span className="font-medium text-ink-100">{r.name}</span><span className="mt-0.5 block text-xs text-ink-300">{r.setup}</span></span>
                <span className="hidden text-sm text-ink-300 sm:inline">{r.metrics.slider?.ms} ms drag</span>
                <span className={`col-start-1 text-xs sm:col-start-auto sm:text-sm ${r.outcome === 'fallback' ? 'text-warn' : 'text-ink-300'}`}>{COMPLETION_LABEL[r.outcome]}</span>
                <span className="col-start-2 row-start-1 text-signal sm:col-start-auto sm:row-start-auto" aria-hidden>↗</span>
              </button>
            ))}
          </div>
        </section>
        <section className="grid gap-6 border-y border-ink-700 py-8 text-sm leading-relaxed text-ink-300 sm:grid-cols-2">
          <div>
            <h2 className="mb-2 font-display text-lg font-semibold text-ink-100">What this sample covers</h2>
            <p>These visits used the same version of the three-step task, with different phrases. The task accepts a fallback after repeated unsuccessful attempts. WebRTC was automatic at the time and is optional now. Dates use US Central time.</p>
            <p className="mt-3">Different hosts, settings and tasks can change the result. One human baseline and a handful of repeats cannot establish a product ranking, a detection rate or a website’s blocking policy.</p>
          </div>
          <div>
            <h2 className="mb-2 font-display text-lg font-semibold text-ink-100">What stays private</h2>
            <p>These examples contain signal statuses and summary measurements. The charts use counts and rounded samples. We omit addresses, location, headers, fingerprint values, original task links, notes and event logs.</p>
            <p className="mt-3">You can compare your own runs with these examples in <Link to="/dashboard" className="text-signal hover:underline">your dashboard</Link>. Only the public examples have share links.</p>
          </div>
        </section>
        <section>
          <h2 className="mb-4 font-display text-2xl font-semibold">Run your own comparison</h2>
          <StartRun />
        </section>
      </main>
      <SiteFooter />
    </div>
  )
}
