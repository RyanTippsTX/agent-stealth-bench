import { createFileRoute } from '@tanstack/react-router'
import { ResultScale } from '~/components/Result'
import { SiteFooter, SiteHeader } from '~/components/SiteHeader'
import { STALE_AFTER_MS } from '~/lib/run-progress'
import {
  CAUGHT_AT,
  CONCLUSIVE_WEIGHT,
  REACH_META,
  SCORED_SIGNAL_COUNT,
  SCORING_VERSION,
  SIGNALS,
  SITE_REACH,
  STEALTH_HALFWAY,
  UNTRIGGERED_FACTOR,
  isScoredCheck,
  stealthScore,
} from '~/lib/signals'
import { RECORD_CLOSES_MS } from '~/lib/signals/context'

export const Route = createFileRoute('/methodology')({
  head: () => ({
    meta: [
      { title: 'Methodology — Agent Stealth Bench' },
      { name: 'description', content: 'How Agent Stealth Bench measures one visit, counts missing readings and calculates its experimental Stealth Score.' },
    ],
  }),
  component: MethodologyPage,
})

const link = 'text-signal underline underline-offset-4 hover:text-ink-100'
const rules = SITE_REACH.map((reach) => ({
  reach,
  checks: SIGNALS.filter((def) => isScoredCheck(def) && def.reach === reach),
  ...REACH_META[reach],
}))

function MethodologyPage() {
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-14" data-methodology={SCORING_VERSION}>
        <p className="eyebrow">Agent Stealth Bench · Scoring {SCORING_VERSION}</p>
        <h1 className="mt-3 font-display text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">Methodology</h1>
        <p className="mt-4 max-w-3xl text-lg leading-relaxed text-ink-200">
          Each report describes one task visit. Check how it ended, which readings arrived and what raised flags before comparing experimental Stealth Scores.
        </p>
        <nav aria-label="About the benchmark" className="mt-6 flex flex-wrap gap-x-5 gap-y-3 text-sm">
          <a href="/benchmarks" className={link}>Compare public examples</a>
          <a href="/signals" className={link}>Explore live signals</a>
          <a href="/privacy" className={link}>Privacy and data use</a>
        </nav>

        <div className="mt-8 space-y-8 text-base leading-relaxed text-ink-300 [&_h2]:font-display [&_h2]:text-2xl [&_h2]:font-semibold [&_h2]:text-ink-100 [&_section]:scroll-mt-20 [&_section]:space-y-3 [&_strong]:font-medium [&_strong]:text-ink-100">
          <section id="limits" className="card p-5 sm:p-6">
            <h2>What a result can tell you</h2>
            <p>
              The rules have <strong>no calibration against real sites</strong>. The score cannot predict a block or a CAPTCHA, prove a visitor is human,
              or identify the operator. Both false alarms and missed automation are possible.
            </p>
            <p>
              <strong>Declared identity</strong> is a claim. An HTTP client name in the User-Agent can add points.
              Web Bot Auth declarations are shown separately, unverified and unscored.{' '}
              <strong>Automation</strong> can be legitimate, including accessibility and testing tools.
              Assessing <strong>abuse</strong> requires context about permission and impact that this task cannot measure.
            </p>
          </section>

          <section id="coverage">
            <h2>One visit and its coverage</h2>
            <p>
              The server records requests. The task page reports browser features and interactions with the phrase, slider and hold button.
              If a link opens several times, the benchmark uses the visit that submitted, or the one that got furthest if none did.
              The report distinguishes completing all steps from using a fallback.
            </p>
            <p>
              Of {SIGNALS.length} checks, <strong>{SCORED_SIGNAL_COUNT} can contribute points</strong>. Coverage counts those with a pass, warning or failure.
              Missing and informational readings count as neither passes nor flags. Keyboard slider use is informational.
              Skipping optional WebRTC adds no points. A high score can reflect limited coverage.
            </p>
            <p>
              Some checks measure whether a report arrived. For example, a missing JavaScript check-in can flag a loaded page.
              A script blocker or failed request could explain it. Other checks that needed that report remain unmeasured.
            </p>
            <p>
              A run waits up to {RECORD_CLOSES_MS / 1000} seconds after submission for final readings.
              After {STALE_AFTER_MS / 60000} minutes of inactivity, an unfinished run gets a score only if a rule set triggered.
              No scored readings means no score. The live Signals demo updates as readings arrive.
            </p>
          </section>

          <section id="limits-of-observation">
            <h2>What the network can hide</h2>
            <p>
              We see what reaches our hosting platform. Proxies and middleware can change headers and terminate TLS.
              Vercel may expose a TLS fingerprint, but the app cannot reliably capture original header order, HTTP/2 settings
              or the connecting system’s TCP/IP fingerprint. Sites can also use account history and patterns across many visits.
            </p>
            <p>
              IP lookup coverage varies. If the provider omits a hosting or VPN classification, a network name can raise a warning.
              A name alone cannot fail the check. Published agent ranges are evaluated separately.
            </p>
            <p>
              In two earlier visits the page request carried a middleware marker and a Node.js-like TLS fingerprint.
              Later requests looked like browser connections. When both clues appear on the first request, the affected checks now
              report an unavailable reading. IP-based checks also abstain unless later requests confirm the page address.
            </p>
          </section>

          <section id="rules">
            <h2>Three cumulative rule sets</h2>
            <p>
              A failure adds the check’s weight, from 1 to {CONCLUSIVE_WEIGHT}. A warning adds half. Passes never cancel points.
              Each set triggers at its threshold or on a single failure of weight {CONCLUSIVE_WEIGHT}. Each check counts once per set that includes it.
            </p>
            <ol className="card divide-y divide-ink-700">
              {rules.map(({ reach, short, who, checks }) => (
                <li key={reach} className="p-5 sm:px-6" data-rule-set={reach}>
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="font-display text-lg font-semibold text-ink-100">{short}</h3>
                    <span className="font-mono text-sm tabular-nums text-signal">{CAUGHT_AT[reach]} points</span>
                  </div>
                  <p className="mt-1 text-sm">{who}</p>
                  <details className="mt-2 text-sm">
                    <summary className="cursor-pointer text-ink-200 hover:text-signal">View {checks.length} checks added here and their weights</summary>
                    <ul className="mt-2 divide-y divide-ink-800">
                      {checks.map((check) => (
                        <li key={check.id} className="flex items-baseline justify-between gap-4 py-1.5" data-check={check.id}>
                          <span>{check.name}</span>
                          <span className="font-mono tabular-nums text-ink-200">{check.weight}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                </li>
              ))}
            </ol>
          </section>

          <section id="score">
            <h2>Experimental Stealth Score</h2>
            <p>
              We chose the sets, weights and thresholds by hand. The first set triggered determines the score band.
              Higher scores mean fewer weighted flags within a band. Crossing a threshold can cause a large jump.
              We re-evaluate private visits from their stored events. Public examples keep the published signal statuses.
              Both use the current scoring formula, so scores can change between versions.
            </p>
            <div className="card p-5 text-sm sm:p-6">
              <ResultScale />
            </div>
            <p>
              Start at the top of the band. Use the Full set’s total points for the deduction.
              Round the deduction to the nearest integer, rounding halves up. Stop at the bottom of the band.
            </p>
            <ul className="list-disc space-y-2 pl-5 marker:text-ink-400">
              <li>
                <strong>Below all thresholds</strong>, subtract <code>{UNTRIGGERED_FACTOR} × total²</code>. This keeps isolated warnings small.
                One weight-3 warning adds 1.5 points and gives a score of {stealthScore(1, null, 1.5)}.
                With half-point increments, the lowest attainable score in this band is {stealthScore(1, null, CAUGHT_AT.advanced - 0.5)}.
              </li>
              <li>
                <strong>When a set triggers</strong>, count only the points above that first set’s threshold as extra.
                Subtract <code>band size × extra ÷ (extra + {STEALTH_HALFWAY})</code>. Band size includes both endpoints.
                The deduction grows more slowly as extra points accumulate.
              </li>
            </ul>
          </section>

          <section id="sources">
            <h2>Sources and comparisons</h2>
            <p>
              Compare visits with similar coverage, input methods and completion paths. Privacy settings, network relays and device differences
              can affect several checks at once. Public examples are selected observations.
              They cannot establish error rates or how a tool generally performs.
            </p>
            <p>
              Each signal lists its basis. <strong>Measured</strong> refers to a project observation, <strong>Source</strong> to a documented mechanism,
              and <strong>Untested</strong> to an interpretation without a recorded example. None validates a scoring threshold.
            </p>
            <p>
              The <a href="https://github.com/RyanTippsTX/agent-stealth-bench/tree/main/src/lib/signals" className={link}>signal definitions</a> show how readings are evaluated.
              Technical references include the <a href="https://www.w3.org/TR/webdriver/" className={link}>WebDriver specification</a>,{' '}
              <a href="https://dom.spec.whatwg.org/#dom-event-istrusted" className={link}>DOM event trust</a> and{' '}
              <a href="https://www.rfc-editor.org/rfc/rfc9421" className={link}>HTTP Message Signatures</a>.
              Network checks can use <a href="https://ipapi.is/" className={link}>ipapi.is</a> and{' '}
              <a href="https://github.com/RyanTippsTX/agent-stealth-bench/blob/main/src/lib/agent-ranges.ts" className={link}>vendor-published address lists</a>.
            </p>
          </section>
        </div>
      </main>
      <SiteFooter />
    </div>
  )
}
