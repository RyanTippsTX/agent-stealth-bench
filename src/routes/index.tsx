import { createFileRoute } from '@tanstack/react-router'
import { SiteHeader } from '~/components/SiteHeader'
import { useStartTest } from '~/hooks/useStartTest'
import { SIGNALS, SIGNALS_BY_CATEGORY } from '~/lib/signals'
import { STATUS_STYLE, StatusGlyph } from '~/components/Status'
import type { SignalStatus } from '~/lib/signals'

export const Route = createFileRoute('/')({
  component: Landing,
})

const DEMO: { name: string; cells: SignalStatus[]; score: number }[] = [
  { name: 'Human + Chrome', score: 0, cells: ['pass', 'pass', 'pass', 'pass', 'pass', 'pass', 'pass', 'pass', 'pass', 'pass', 'pass', 'pass'] },
  { name: 'Claude in Chrome', score: 9, cells: ['pass', 'pass', 'pass', 'pass', 'pass', 'pass', 'pass', 'pass', 'warn', 'pass', 'warn', 'pass'] },
  { name: 'Cloud browser agent', score: 41, cells: ['pass', 'pass', 'fail', 'pass', 'pass', 'warn', 'fail', 'pass', 'pass', 'warn', 'pass', 'warn'] },
  { name: 'Playwright headless', score: 78, cells: ['fail', 'pass', 'fail', 'pass', 'fail', 'fail', 'fail', 'warn', 'fail', 'fail', 'fail', 'warn'] },
  { name: 'WebFetch tool', score: 92, cells: ['fail', 'fail', 'fail', 'fail', 'na', 'na', 'na', 'na', 'na', 'na', 'na', 'na'] },
]
const DEMO_COLS = ['Bot UA', 'Headers', 'IP rep.', 'Runs JS', 'webdriver', 'Headless', 'GPU', 'Timezone', 'Mouse', 'Typing', 'isTrusted', 'Scroll']

function Landing() {
  const { user } = Route.useRouteContext()
  const { start, busy, error } = useStartTest()
  return (
    <div className="min-h-screen">
      <SiteHeader user={user} />
      <section className="relative overflow-hidden border-b border-ink-800">
        <div className="absolute inset-0 grid-bg [mask-image:radial-gradient(ellipse_at_top,black_30%,transparent_75%)]" />
        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 pt-16 pb-20 sm:pt-24 grid gap-12 lg:grid-cols-[1.1fr_1fr] items-center [&>*]:min-w-0">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-ink-700 bg-ink-900/80 px-3 py-1 text-xs text-ink-300">
              <span className="h-1.5 w-1.5 rounded-full bg-signal" /> {SIGNALS.length} detection signals · server + browser + behavior
            </p>
            <h1 className="mt-5 font-display text-4xl sm:text-6xl font-semibold tracking-tight leading-[1.05]">
              Can websites tell your AI agent is a <span className="text-signal">bot</span>?
            </h1>
            <p className="mt-5 text-lg text-ink-300 max-w-xl leading-relaxed">
              Agent Stealth Bench sends your agent — ChatGPT Agent, Claude in Chrome, Comet, Grok, Browser Use, a plain fetch tool — to a
              test page that measures everything a bot-detection system would. Then it shows you, signal by signal, <em>how</em> the site knew.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <button className="btn-primary px-5 py-3 text-base" data-cta="test-my-ai" disabled={!!busy} onClick={() => start('ai')}>
                {busy ? 'Starting…' : 'Test my AI'}
              </button>
              {/* Plain <a>: /signals scores the page request itself, so it must be a real document navigation. */}
              <a href="/signals" className="btn-ghost px-5 py-3 text-base" data-cta="test-myself">Test myself</a>
            </div>
            <p className="mt-3 text-sm text-ink-400">You and your AI do the same task, so you can compare what the website observes.</p>
            {error && <p className="mt-2 text-sm text-fail" role="alert">{error}</p>}
          </div>
          <DemoMatrix />
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 sm:px-6 py-20">
        <h2 className="font-display text-3xl font-semibold tracking-tight">How it works</h2>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {[
            ['01', 'Copy one prompt', 'Click Test my AI and paste the prompt into ChatGPT, Claude, Gemini or any other AI. No account, no setup.'],
            ['02', 'Your AI does a small task', 'It visits a private test page, reads a code, types it in and submits. The page measures everything a bot-detection system would.'],
            ['03', 'Compare with yourself', 'Do the same task yourself, then compare both in one matrix, signal by signal. Label tests by product or browsing method if you like.'],
          ].map(([n, t, d]) => (
            <div key={n} className="card p-6">
              <div className="font-mono text-sm text-signal">{n}</div>
              <h3 className="mt-3 font-display text-xl font-semibold">{t}</h3>
              <p className="mt-2 text-ink-300 leading-relaxed">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="border-y border-ink-800 bg-ink-900/40">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-20">
          <h2 className="font-display text-3xl font-semibold tracking-tight">Every layer a site can look at</h2>
          <p className="mt-3 text-ink-300 max-w-2xl">
            Bot detection is not one trick. It is a stack of cheap checks on the first request, JavaScript probes of the browser, and
            behavioral analysis of how the page is used. An agent has to pass all of them.
          </p>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {SIGNALS_BY_CATEGORY.map((c) => (
              <div key={c.category} className="rounded-2xl border border-ink-700 bg-ink-950 p-5">
                <h3 className="font-display font-semibold">{c.label}</h3>
                <p className="mt-1 text-sm text-ink-400">{c.blurb}</p>
                <ul className="mt-3 space-y-1 text-sm text-ink-300">
                  {c.signals.slice(0, 5).map((s) => (
                    <li key={s.id} className="flex gap-2"><span className="text-signal">›</span>{s.name}</li>
                  ))}
                  {c.signals.length > 5 && <li className="text-ink-500">+{c.signals.length - 5} more</li>}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 sm:px-6 py-20 grid gap-10 lg:grid-cols-2">
        <div>
          <h2 className="font-display text-3xl font-semibold tracking-tight">Built for people who use agents</h2>
          <p className="mt-4 text-ink-300 leading-relaxed">
            If your agent keeps hitting CAPTCHAs, "access denied" pages or silently-degraded content, it is being classified. Knowing
            <em> which</em> signal gave it away tells you whether to switch tools, run the agent in your own browser, or simply accept that
            the site wants to know it is talking to a bot.
          </p>
          <p className="mt-4 text-ink-300 leading-relaxed">
            The report also writes a web-access <span className="font-mono text-signal">skill</span> for your agent: what gives it away,
            what it can change, and when to ask you for a different tool. You read it first, then paste it into the agent.
          </p>
        </div>
        <div className="card p-6 font-mono text-sm leading-relaxed text-ink-300">
          <div className="text-ink-500"># what a plain fetch tool looks like to a server</div>
          <div><span className="text-fail">✕</span> user-agent: <span className="text-ink-100">Mozilla/5.0 … ChatGPT-User/1.0</span></div>
          <div><span className="text-fail">✕</span> accept-language: <span className="text-ink-500">(missing)</span></div>
          <div><span className="text-fail">✕</span> sec-fetch-mode: <span className="text-ink-500">(missing)</span></div>
          <div><span className="text-fail">✕</span> ip: <span className="text-ink-100">AS8075 Microsoft · datacenter</span></div>
          <div><span className="text-fail">✕</span> javascript: <span className="text-ink-100">never executed</span></div>
          <div className="mt-3 text-ink-500"># and a headless browser</div>
          <div><span className="text-fail">✕</span> navigator.webdriver: <span className="text-ink-100">true</span></div>
          <div><span className="text-fail">✕</span> webgl renderer: <span className="text-ink-100">Google SwiftShader</span></div>
          <div><span className="text-warn">!</span> click offset from center: <span className="text-ink-100">0.0px</span></div>
        </div>
      </section>

      <footer className="border-t border-ink-800 py-10 text-center text-sm text-ink-500">
        Built with TanStack Start + Supabase for a hackathon. Educational tool — be a good citizen of the web.
      </footer>
    </div>
  )
}

function DemoMatrix() {
  return (
    <div className="card bg-ink-900/90 p-5 shadow-2xl shadow-black/40">
      <div className="flex items-center justify-between">
        <div className="text-xs uppercase tracking-wider text-ink-400">Example results</div>
        <div className="text-xs text-ink-500">illustrative</div>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="text-xs">
          <thead>
            <tr>
              <th />
              <th className="px-1 pb-2 text-ink-500 font-normal">risk</th>
              {DEMO_COLS.map((c) => (
                <th key={c} className="px-0.5 pb-2 align-bottom">
                  <span className="[writing-mode:vertical-rl] rotate-180 font-normal text-ink-500 whitespace-nowrap">{c}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DEMO.map((r) => (
              <tr key={r.name}>
                <td className="pr-3 py-1 whitespace-nowrap text-ink-200">{r.name}</td>
                <td className={`px-1 text-center font-mono ${r.score < 12 ? 'text-pass' : r.score < 30 ? 'text-warn' : 'text-fail'}`}>{r.score}</td>
                {r.cells.map((c, i) => (
                  <td key={i} className="p-0.5">
                    <div className={`grid h-5 w-5 place-items-center rounded text-[10px] font-bold ${STATUS_STYLE[c].bg} ${STATUS_STYLE[c].text}`}><StatusGlyph status={c} /></div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
