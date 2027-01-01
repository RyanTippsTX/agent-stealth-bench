import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { BehaviorChart, ChartSwitch } from '~/components/BehaviorChart'
import { SiteFooter, SiteHeader } from '~/components/SiteHeader'
import { StartRun } from '~/components/StartRun'
import { publicPair, REFERENCES, type View } from '~/lib/comparison'
import { SIGNALS, SIGNALS_BY_CATEGORY } from '~/lib/signals'

export const Route = createFileRoute('/')({ component: Landing })

const CASES = {
  typing: { id: 'skydive', heading: 'Same browser signals, different typing', detail: 'The network address and browser fingerprints matched. Only three signal statuses differed, all related to input.' },
  slider: { id: 'browser-use-b', heading: 'Two drags, just 6 ms apart', detail: 'The person changed speed through the drag. Browser Use moved at a nearly constant speed.' },
  mouse: { id: 'chatgpt-a', heading: 'How did the pointer get there?', detail: 'Both ChatGPT clicks had very little movement just before them. All six human clicks had a longer approach.' },
}

function FeaturedComparison() {
  const [view, setView] = useState<View>('slider')
  const story = CASES[view]
  const { left, right } = publicPair('human-chrome', story.id)
  return (
    <section aria-label="Real benchmark comparison" className="min-w-0 rounded-2xl border border-ink-600 bg-ink-900/95 p-5 shadow-2xl shadow-black/40 sm:p-7" data-featured-comparison>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="eyebrow">Real visits</span>
        <ChartSwitch view={view} onChange={setView} />
      </div>
      <h2 className="mt-5 mb-4 font-display text-2xl font-semibold tracking-tight" aria-live="polite">{story.heading}</h2>
      <BehaviorChart runs={[left, right]} view={view} />
      <p className="mt-4 text-sm leading-relaxed text-ink-200">{story.detail}</p>
      <Link to="/benchmarks" search={{ left: left.id, right: right.id, view }} className="mt-4 inline-flex text-sm font-medium text-signal hover:underline">
        Explore this comparison →
      </Link>
    </section>
  )
}

function Landing() {
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main>
        <section className="relative isolate overflow-hidden border-b border-ink-700">
          <div aria-hidden className="grid-bg absolute inset-0 -z-10 [mask-image:radial-gradient(ellipse_at_top_right,black_5%,transparent_80%)]" />
          <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_80%_30%,#13453e40,transparent_55%)]" />
          <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-[1fr_1fr] lg:gap-14 lg:py-20">
            <div className="min-w-0">
              <p className="eyebrow">{SIGNALS.length} signals · One short task</p>
              <h1 className="mt-5 max-w-xl font-display text-[2.55rem] leading-[1.05] font-semibold tracking-[-0.045em] text-balance sm:text-6xl lg:text-[3.5rem] xl:text-[4rem]">
                What does a website see when <span className="text-signal">your AI agent</span> takes over?
              </h1>
              <p className="mt-5 max-w-xl text-lg leading-relaxed text-ink-300">
                Give your agent a one-minute browsing task, then try it yourself. Compare the browser, network and input signals a bot detector could observe.
              </p>
              <div className="mt-7"><StartRun /></div>
              <nav aria-label="Explore without a run" className="mt-6 flex flex-col items-start gap-3 text-sm font-medium">
                <Link to="/benchmarks" className="text-signal hover:underline" data-cta="benchmarks">Explore {REFERENCES.length} real benchmark runs →</Link>
                <a href="/signals" className="text-ink-200 hover:text-signal" data-cta="explore-signals">See what your browser reveals right now →</a>
              </nav>
            </div>
            <FeaturedComparison />
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-20">
          <h2 className="font-display text-3xl font-semibold tracking-tight">One task, two visits</h2>
          <ol className="mt-7 grid gap-7 md:grid-cols-3 md:gap-10">
            {[
              ['Send a private task', 'Copy the prompt and paste it into a browsing agent. It enters a short phrase, moves a slider, then holds a button.'],
              ['Try it yourself', 'Start a fresh run in your own browser. Each task closes after submission, so you and your agent need separate links.'],
              ['Compare the evidence', 'See where the signals differ. Inspect the measurements, which steps were completed and what else could explain a flagged check.'],
            ].map(([label, text], i) => (
              <li key={label} className="border-t border-ink-600 pt-4">
                <div className="flex items-baseline gap-3"><span className="font-mono text-xs text-signal">0{i + 1}</span><h3 className="font-display text-xl font-semibold">{label}</h3></div>
                <p className="mt-2 text-sm leading-relaxed text-ink-300">{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="border-y border-ink-700 bg-ink-900/40">
          <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-16">
            <p className="eyebrow">The hidden word experiment</p>
            <div className="mt-4 grid items-center gap-8 md:grid-cols-2 md:gap-12">
              <div>
                <h2 className="font-display text-3xl font-semibold tracking-tight">Did the visitor read the screen or the markup?</h2>
                <p className="mt-4 leading-relaxed text-ink-300">
                  Both Browser Use visits included a word that appeared in the page markup but was invisible on screen. The human visit left it out.
                  Either answer works. This observation alone can’t tell us how the visitor read the page, so it earns no points.
                </p>
                <Link to="/benchmarks" search={{ left: 'browser-use-a', right: 'browser-use-b', view: 'typing' }} className="mt-4 inline-flex text-sm font-medium text-signal hover:underline">
                  Compare the two visits →
                </Link>
              </div>
              <div className="card space-y-5 p-6">
                <p className="text-xs font-medium text-ink-300">Illustration with a sample phrase</p>
                <div>
                  <p className="text-xs text-ink-400">Visible text</p>
                  <p className="mt-1 font-mono text-lg sm:text-xl">silver oak river</p>
                </div>
                <div className="border-t border-ink-700 pt-4">
                  <p className="text-xs text-ink-400">Text in the markup</p>
                  <p className="mt-1 font-mono text-lg sm:text-xl">silver <mark className="rounded bg-violet-400/15 px-1 text-violet-300">breeze</mark> oak river</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-4 pt-14 pb-6 sm:px-6 sm:pt-20">
          <h2 className="font-display text-3xl font-semibold tracking-tight">What can a site measure?</h2>
          <p className="mt-3 max-w-2xl leading-relaxed text-ink-300">
            Explore {SIGNALS.length} signals in your browser. The experimental Stealth Score summarizes the rules this benchmark triggered. A site’s decision to allow, challenge or block a visit depends on its own policies.
          </p>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {SIGNALS_BY_CATEGORY.map((c) => (
              <li key={c.category}>
                <a className="card flex h-full items-center justify-between gap-2 px-4 py-4 text-sm text-ink-200 hover:border-signal hover:text-signal" href={`/signals#sig-${c.signals[0].id}`}>
                  {c.label}<span className="font-mono text-xs text-ink-400">{c.signals.length} ↗</span>
                </a>
              </li>
            ))}
          </ul>
          <Link to="/methodology" className="mt-6 inline-block text-sm font-medium text-signal hover:underline">Read the methodology and limitations →</Link>
        </section>
      </main>
      <SiteFooter />
    </div>
  )
}
