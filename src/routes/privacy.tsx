import { createFileRoute } from '@tanstack/react-router'
import { SiteFooter, SiteHeader } from '~/components/SiteHeader'

export const Route = createFileRoute('/privacy')({
  head: () => ({
    meta: [
      { title: 'Privacy and data use — Agent Stealth Bench' },
      { name: 'description', content: 'What task creators can see, what the public demos measure, how long data can stay on the server and how to delete a run.' },
    ],
  }),
  component: PrivacyPage,
})

const sections = [
  ['tasks', 'Task visits'],
  ['demos', 'Public demos'],
  ['network', 'Network checks'],
  ['storage', 'Browser storage'],
  ['deletion', 'Deleting data'],
] as const

function PrivacyPage() {
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-14">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-signal">Agent Stealth Bench</p>
        <h1 className="mt-3 font-display text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">Privacy and data use</h1>
        <p className="mt-4 max-w-3xl text-lg leading-relaxed text-ink-200">
          Opening an active task starts recording for the person who created the run. The two public demos evaluate readings in your browser.
          All three pages can trigger an IP lookup on the server.
        </p>
        <nav aria-label="Privacy topics" className="mt-6 flex flex-wrap gap-x-5 gap-y-3 text-sm">
          {sections.map(([id, label]) => (
            <a key={id} href={`#${id}`} className="text-signal underline underline-offset-4 hover:text-ink-100">{label}</a>
          ))}
        </nav>

        <div className="mt-8 space-y-8 text-base leading-relaxed text-ink-300 [&_h2]:font-display [&_h2]:text-2xl [&_h2]:font-semibold [&_h2]:text-ink-100 [&_section]:scroll-mt-20 [&_section]:space-y-3 [&_strong]:font-medium [&_strong]:text-ink-100">
          <section id="tasks" className="card p-5 sm:p-6">
            <h2>What the run creator can see</h2>
            <p>
              Anyone with a task link can open it and submit while it is active. The link alone does not give access to the report.
              The creator can inspect the results and raw events, including visits that never finished.
              If you paste a task prompt into another service, that service receives the link and anything else you paste.
            </p>
            <ul className="list-disc space-y-2 pl-5 marker:text-ink-400">
              <li><strong>Requests.</strong> IP address, approximate location, network, headers, TLS connection details, timestamps, visit IDs and which resources loaded. The app redacts cookie and authorization headers.</li>
              <li><strong>Browser.</strong> Settings, screen and graphics details, fonts, speech voice names, media device counts, rendering and audio fingerprints, automation indicators and script errors.</li>
              <li><strong>Interactions.</strong> Pointer paths, clicks, pressure, scrolling, focus, key timings, pastes, slider and button use. The recorder tracks key types and timing. Submitted text can be saved, including wrong answers and hidden form fields.</li>
            </ul>
            <p className="text-ink-200">Enter only the task phrase. Keep sensitive details out of run titles and notes.</p>
          </section>

          <section id="demos">
            <h2>What stays in the demos</h2>
            <p>
              <strong>Signals</strong> compares the server’s view of your requests with browser and interaction readings in this tab.
              <strong> Fingerprint</strong> compares browser and system summaries locally. Neither demo creates a dashboard run.
            </p>
            <p>
              A copied <strong>Fingerprint</strong> comparison link carries sensitive details after the <code className="font-mono text-ink-200">#</code>, including hashes,
              hardware and language settings, font and voice summaries, time zone and network information.
              Browsers omit this fragment from the page request. <strong>Anyone with the link can read it.</strong> It can persist in history,
              synced clipboards or messages. Clearing the comparison does not erase copies.
            </p>
            <p>
              <strong>Benchmarks</strong> links share the selected chart and names of curated examples. They contain no private run data or fingerprint hashes.
            </p>
          </section>

          <section id="network">
            <h2>Network checks and third parties</h2>
            <p>
              <strong>IP lookup.</strong> On a cache miss, the server may send a public IP address to ipapi.is over HTTPS for provider,
              location and network information. The server also checks downloaded lists of agent addresses locally.
            </p>
            <p>
              <strong>Cache lifetime.</strong> The server reuses results in memory for six hours. The database stores the IP and raw
              provider response and reuses a row for seven days after an update. These windows govern reuse.
              Older records can remain indefinitely because the app has no automatic purge.
            </p>
            <p>
              <strong>Optional WebRTC.</strong> Off by default on tasks and Signals. If you choose to run it, your browser contacts
              Google and Cloudflare STUN servers. They may see an address hidden by a web proxy. On Signals, the response stays in
              this tab. On tasks, the server saves the reading for the creator and may look up a different public address through ipapi.is.
              Task submissions with JavaScript also record whether you requested the check. Skipping adds no points and never blocks completion.
            </p>
            <p>
              <strong>Hosting.</strong> Vercel processes page requests. Supabase hosts the Postgres database.
              Providers may keep their own logs under their own policies.
            </p>
          </section>

          <section id="storage">
            <h2>Cookies and browser storage</h2>
            <p>
              <strong>Run creator.</strong> Starting your first run sets <code className="font-mono text-ink-200">asb_user</code>, an HTTP-only
              cookie with a random secret. The database keeps its hash. We only create the task after your browser returns this cookie. Accessing your runs renews it for up to
              400 days, so continued use can keep it active indefinitely. Anyone using that browser profile may access the runs.
            </p>
            <p>
              <strong>Task visitor.</strong> An active task sets an HTTP-only <code className="font-mono text-ink-200">asb_v_…</code> cookie
              for that run for up to 24 hours. Its visit ID links requests and shows whether the browser returned the cookie.
            </p>
            <p>
              The dashboard uses local storage for the matrix view and the last time a prompt was copied for each run.
              These entries may remain until you clear site data. Browser history can also remember the prompt’s copied status.
              For a baseline you run yourself, session storage keeps the run ID and task path in that tab until it closes so you can return to your report.
            </p>
          </section>

          <section id="deletion" className="card p-5 sm:p-6">
            <h2>How to delete a run</h2>
            <p>
              <strong>Creators can delete a run from the dashboard.</strong> This removes the run, its prompt, title, notes and associated events from the app database.
              Archiving, completing or timing out a run keeps those records. The app sets no automatic expiry for runs.
            </p>
            <p>
              Delete runs before clearing your cookies. Losing the creator cookie can permanently remove your access while the data remains.
              If someone sent you a task, ask the creator to delete the run.
            </p>
            <p>
              Run deletion leaves the separate IP cache, creator record and run count in place. It cannot remove provider logs,
              backups or copies shared outside the app.
            </p>
          </section>
        </div>
      </main>
      <SiteFooter />
    </div>
  )
}
