import { createFileRoute } from '@tanstack/react-router'
import { SiteHeader } from '~/components/SiteHeader'
import { SIGNALS, SIGNALS_BY_CATEGORY } from '~/lib/signals'

export const Route = createFileRoute('/signals')({
  head: () => ({ meta: [{ title: 'Signals — Agent Stealth Bench' }] }),
  component: SignalsPage,
})

function SignalsPage() {
  const { user } = Route.useRouteContext()
  return (
    <div className="min-h-screen">
      <SiteHeader user={user} />
      <main className="mx-auto max-w-5xl px-4 sm:px-6 py-12">
        <h1 className="font-display text-4xl font-semibold tracking-tight">How sites tell bots from people</h1>
        <p className="mt-3 text-ink-300 max-w-3xl leading-relaxed">
          The {SIGNALS.length} checks every run is scored on, grouped by layer. Weights (w1–w5) show how much each contributes to the
          bot risk score; fingerprint rows are recorded for comparison only.
        </p>
        <nav className="mt-6 flex flex-wrap gap-2">
          {SIGNALS_BY_CATEGORY.map((c) => (
            <a key={c.category} href={`#${c.category}`} className="rounded-full border border-ink-700 px-3 py-1 text-sm text-ink-300 hover:text-signal hover:border-signal">
              {c.label}
            </a>
          ))}
        </nav>
        <div className="mt-10 space-y-12">
          {SIGNALS_BY_CATEGORY.map((c) => (
            <section key={c.category} id={c.category} className="scroll-mt-20">
              <h2 className="font-display text-2xl font-semibold">{c.label}</h2>
              <p className="text-ink-400 mt-1">{c.blurb}</p>
              <div className="mt-5 grid gap-3">
                {c.signals.map((s) => (
                  <article key={s.id} className="card p-5">
                    <div className="flex items-baseline justify-between gap-3">
                      <h3 className="font-display text-lg font-semibold">{s.name}</h3>
                      <span className="font-mono text-xs text-ink-500">{s.weight ? `w${s.weight}` : 'info'}</span>
                    </div>
                    <p className="mt-2 text-ink-300 leading-relaxed"><span className="text-signal font-medium">How a site knows: </span>{s.how}</p>
                    {s.evade !== '—' && <p className="mt-2 text-ink-400 leading-relaxed text-sm"><span className="text-warn font-medium">What agents do: </span>{s.evade}</p>}
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>
      </main>
    </div>
  )
}
