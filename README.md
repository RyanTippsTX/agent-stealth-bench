# agent-stealth-bench

**Which AI agent + browser tool combos get detected as bots, and how can a site tell?**

Click **Test my agent**. A run is created right away: you get its prompt and its private URL. Paste the prompt into whatever AI you use (ChatGPT, Claude, Gemini, …), or open the link yourself for a human baseline. No account and no setup. On the run's page the visitor does a short task: type a phrase, drag a slider, scroll down, then press and hold Finish. Meanwhile the page records the same signals a bot-detection system would use.

**Dashboard** (`/dashboard`) is a runs × signals matrix, one row per run, in the order you choose: drag a row by the grip on its left edge (or focus the grip and use the arrow keys) to move it. A new run, or one brought back from the archive, goes to the bottom. The order is saved with your runs, so every browser signed in as you sees the same one. Each row shows when the run was completed, or else when it started, or else when it was created. Each run has an auto title ("Run #3") and optional notes (handy for pasting the agent's report back); both are editable any time. Per run there is a drill-down with "how a site knows" explanations and one of four results, from "Looks human" to "Nearly every site can tell". Beside each run's title a pill gives its state: "Waiting for visit", "In progress", "Didn't finish" or "Page error"; a completed run has no pill in the matrix (its result says it). A run with notes has a note icon beside its title. Archived runs list their run, created and completed dates, stealth score and result. A waiting run never expires. The page checks for its visit for an hour after it was created or its prompt was last copied, and for 15 minutes after the page is opened, so coming back to it later still picks the visit up. "Stealth score" stays empty until there is a result. The task lets every agent finish (the third try at the phrase, the slider or the hold goes through), so "Didn't finish" means the agent quit or the page broke, and the run is worth redoing. The run says which: the page hit an error, the agent read the page without using the form or the link, it opened the page and did nothing more, or it stopped at step 1, 2 or 3. Such a run keeps a result only if it was caught before it stopped. The matrix has a compact view, which fits every scored check on one screen and leaves out the fingerprints (they count toward no result), and a detailed view with every column named. A finished run with something flagged also offers its findings as a short note to paste to your agent; the task page itself never shows a result, so an agent learns how it did only if you pass it on. **Signals** (`/signals`) explains every signal and runs the live ones on your own session. **Fingerprint** (`/fingerprint`) is a demo of recognising one device across different browsers.

Built for a Supabase hackathon. The docs:

- [`docs/bot-detection-research.md`](docs/bot-detection-research.md): the detection reference the first signals came from.
- [`docs/advanced-signals.md`](docs/advanced-signals.md): the signals added since, what a complete set would need, and what was measured.
- [`docs/results.md`](docs/results.md): how a run gets one of its four results, and how the first runs against real agents came out.
- [`docs/device-fingerprinting.md`](docs/device-fingerprinting.md): what survives a change of browser, and how the demo uses it.
- [`docs/validation-runs.md`](docs/validation-runs.md): the fixed set of agents, scripts and people to run after a big change, and how to do a round.

## Stack

TanStack Start (React, Vite, Nitro → Vercel), Tailwind CSS v4, Postgres (Supabase-hosted, reached with the `postgres` driver), and pnpm. No auth provider: identity is an anonymous cookie.

## Setup

```bash
pnpm install
# .env (gitignored); see .env.example
#   DATABASE_URL=   server only: Postgres via the transaction pooler, as the app's backend role
pnpm dev          # http://localhost:3000
pnpm typecheck
pnpm test         # unit tests (vitest)
pnpm build
```

Browsers never talk to the database. The app server does all reads and writes on `DATABASE_URL` (role `agent_stealth_bench_backend`) and checks ownership in its queries. A missing env var throws a clear error on first use. The schema lives in `supabase/migrations/`: the full run-first schema, plus four small patches for databases created before them (pin / archive and frozen completed runs; the task phrase, without a confirmation code; the table that keeps vendors' published agent addresses; the matrix order, which replaced pinning).

### Local database and e2e

Never run the e2e scripts against production. Use the in-memory PGlite database, which applies the migrations and checks the access rules on start:

```bash
pnpm db:local     # serves postgres://postgres@127.0.0.1:54329/postgres
pnpm build && DATABASE_URL=postgres://postgres@127.0.0.1:54329/postgres PORT=3000 node .output/server/index.mjs
DATABASE_URL=postgres://postgres@127.0.0.1:54329/postgres pnpm e2e        # headless Chrome + curl visits, matrix UI
DATABASE_URL=postgres://postgres@127.0.0.1:54329/postgres pnpm e2e:flow   # the dashboard flow through the UI
```

### Baselines

[`scripts/baselines/`](scripts/baselines) holds fixed automations to take a run the same way each time, so a change to the benchmark can be checked against a client whose behavior is known. They are examples to run by hand against a run you created, not part of the build or the tests. `playwright-chromium.mjs` is the simplest bot: a plain Playwright script in Playwright's own headless Chromium, which should score worse than anything else benchmarked. `browser-use-stealth.mjs` takes the same steps in Browser Use's hosted stealth Chrome, and `browser-use-agent.mjs` hands the prompt to Browser Use's own cloud agent.

[`docs/validation-runs.md`](docs/validation-runs.md) lists the visitors to run the benchmark against after a big change, and how a coding agent can do most of a round. [`scripts/validation/`](scripts/validation) has its helpers: `new-run.mjs` creates a run on your dashboard and prints its prompt, and `read-runs.mjs` reads runs from the database, read-only, and scores them with the checkout's code.

## How it works

```
users ─< runs ─< run_events (raw jsonb)
ip_reputation_cache
```

- **Anonymous users.** A user is a random secret in an httpOnly cookie (`asb_user`), refreshed on every visit so it lasts indefinitely; the database stores only its sha256 (`src/server/user.server.ts`). The first run creates the user. Every run query filters by `user_id`, so nobody can see or edit someone else's runs.
- **Runs.** `createRun` numbers the run per user (`users.runs_created`), titles it "Run #N", and stores the exact prompt and its template version (`src/lib/prompt.ts`). The prompt is two sentences: open the page in a browser and follow its steps, then say which browser or tool it was. Title and notes are editable; an empty title goes back to "Run #N". Runs aren't deleted.
- `src/lib/tiers.ts` classifies what actually visited.
- **Run page** `src/routes/r.$token.tsx` (public, no auth). Its server loader (`src/server/run.functions.ts`) validates the token, captures the request (headers with cookies and authorization redacted, IP, Vercel geo, any JA3/JA4 headers, IP reputation, and whether the address is on a list an AI vendor publishes for its own agents), and stores a `server_request` event. The steps and what they ask for are plain server-rendered HTML.
- **Visits.** Each load of the run page is a visit with its own id. Everything the page sends afterwards carries the id, and the page sets it in a cookie. A run is assessed from one visit: the one that finished the task, or the one that got furthest (`src/lib/signals/context.ts`). So an agent that fetches the link and then opens it in a browser is reported as two clients, not scored as one blended client, and requests that come back without the cookie show a client that keeps no state.
- **The task** is shaped by what it lets the page measure. It takes a person about a minute, which also gives late readings (speech voices, agent overlays) time to arrive. The page tells the visitor only that the task is done, never a result, so a second run by the same agent is not coached by the first. Its parts:
  - **A phrase to type** (`src/lib/task-phrase.ts`, about twenty keystrokes): long enough to judge typing rhythm and key hold times. Typing is judged from the keys pressed in this box only.
  - **Press and hold to finish.** The Finish button sits a full screen below the other steps, so reaching it takes scrolling and a second pointer trip, and it has to be held for a second and a half, by a pointer or by Space or Enter. This is the press-and-hold challenge some large sites show visitors they are unsure of, and a tool that can only click cannot do it. The third press that does not finish the task (let go too early, or held before the slider is at its end) finishes it anyway, so the run is still recorded, as one that never held the button or never moved the slider.
  - **A slider to drag** from one end of its track to the other, the other challenge large sites show visitors they are unsure of. The page keeps each drag's path and timing: a press at one end and a release at the other with nothing between is a jump, and a level line at one speed is a program. The arrow keys move it too.
  - **A honeypot**, as many real forms have: a text field that is off screen, out of the Tab order and hidden from screen readers, so only something filling every field in the markup fills it.
  - **One trap of our own**, recorded and never scored, since no site is known to use it: one decoy word sits inside the phrase in the markup but is not drawn on screen. A visitor that types it read the page's code and not the screen. The phrase is accepted with or without it.
- **Agent addresses.** `src/server/agent-ranges.server.ts` downloads the address lists AI vendors publish for their own agents, fetchers and crawlers (the sources are in `src/lib/agent-ranges.ts`), keeps each for a month in the `agent_ip_lists` table, and checks the page request's address against them. A match is named in the IP reputation signal. A list that cannot be downloaded is used from its last copy, or reported as not checked.
- **No-JS detection:** an `<img>` pixel, a CSS background pixel and a `<noscript>` pixel (`/api/px/<token>/*.gif` → `pixel` events). The client sends a `js_beacon` on hydration.
- **Client probes:**
  - `src/probe/fingerprint.ts`: webdriver, automation globals, the DevTools-protocol console traps, native-function tampering, plugins, `window.chrome`, the permissions quirk, WebGL renderer, screen/window geometry, iframe and worker consistency, JS engine quirks, codecs, media devices, canvas/audio/WebGL hashes, and fonts.
  - `src/probe/gpu.ts`: the GPU's arithmetic signature (float results computed in a shader and read back bit for bit).
  - `src/probe/behavior.ts`: mouse path, clicks and centre offset, press and key hold times, pointer pressure, `isTrusted`, keystroke timing, paste, scroll source, focus/visibility, agent controls injected into the page, and time-to-submit. It also reads the speech voices, which browsers list too late for the load-time fingerprint.
  - `src/probe/webrtc.ts`: the address two public STUN servers see the browser at. A proxy carries the page request but usually not this packet, so the server compares the two. The visitor's browser contacts Google's and Cloudflare's STUN servers for it.
  - All post to `/api/ev/<token>`.
- **Three ways to finish the task:**
  - the JS form (`/api/complete/<token>`, which includes the behavior snapshot)
  - the plain HTML `<form method=post>` (`/api/submit/<token>`)
  - `GET /api/submit/<token>?code=…` for fetch-only tools
- **Writes from the test page** go only through the token-validated `SECURITY DEFINER` functions (`record_run_event`, `get_run_task`, `complete_run`), called by the server on its own connection. Abuse guard: tokens must match `^[0-9a-f]{36}$` before any DB call, bodies are capped at 200 KB, client event kinds are allow-listed, and the DB caps each run at 3000 events.
- **Analysis** runs in app code (`src/lib/signals`), so new signals never need a migration.
- **Signals** `src/routes/signals.tsx` (public, `noindex`). Explains every signal and runs the live ones on the visitor's own session: the loader returns the server's capture of the page request, the page runs the same fingerprint and behavior probes, and `analyzeLive()` (`src/lib/signals/live.ts`) feeds them through `analyzeRun()` as in-memory events. Nothing is written to the database.
- **Fingerprint** `src/routes/fingerprint.tsx` (public, `noindex`). `src/probe/device.ts` measures the machine under the browser, and `src/lib/device-id.ts` turns that into a Device ID (hashed from what every browser reports alike), a Browser ID (the classic fingerprint), and a weighted comparison of two browsers. The other browser's measurements arrive in the link's fragment, so nothing is stored or sent.

## Adding a signal

Add an object to one of the arrays in `src/lib/signals/defs-*.ts`:

```ts
{
  id: 'my_signal',
  name: 'Short name',
  category: 'automation',        // identity | network | javascript | automation | consistency | behavior | challenge | fingerprint
  weight: 3,                      // 0 = informational, 5 = conclusive alone
  reach: 'common',                // who runs a check like it: basic | common | advanced (beyond = no site; never scored)
  how: 'How a site knows…',       // shown in drill-down and /signals
  evade: 'What agents do about it…',
  evaluate(ctx) {                 // ctx: page request, all requests, pixels, jsBeacon, fingerprint, behavior, completion…
    return { status: 'fail', summary: 'one-line evidence', evidence: { … } }
  },
}
```

If it needs new raw data, add the field in `src/probe/*` and to `src/lib/probe-types.ts`. Nothing else needs to change: the matrix, drill-down, result and /signals all read from the registry.

## Results

A run gets a stealth score from 0 to 100, higher being better, and one of four results that says who would be able to tell that the visitor was a bot. The result sets the range the number falls in, and how much was flagged sets where in it, so the two never disagree. The matrix shows the number alone, in its result's color. The hover card and the run page add a meter and the result by name. The meter has five notches of 20 points each and more is better, so a run that looks human lights four or five and every other run three or fewer:

| Result | Stealth score | Meter | Who would catch it |
|---|---|---|---|
| Looks human | 61–100 | 4 or 5 notches, green | Nobody |
| Strictest sites can tell | 41–60 | 3 notches, amber | Sites with strict bot protection |
| Many sites can tell | 21–40 | 2 notches, orange | Sites with standard bot protection, and stricter |
| Nearly every site can tell | 0–20 | 1 notch, red | Even sites with minimal bot protection |

The number is for telling apart two runs with the same result. It is not a probability: a lower one means more was flagged.

Each signal has a weight from 1 to 5 and a `reach`: whether sites with minimal bot protection run a check like it (`basic`), sites with standard bot protection do (`common`), or only sites with strict bot protection do (`advanced`). A fail flags the weight in points and a warn half; these are evidence against the visit, not points of the stealth score, and the site shows them only under "How is this worked out?". A level of protection acts once the points flagged among the checks it runs reach what it needs: 6 for minimal, 4 for standard, 3 for strict. One weight-5 fail, such as a bot User-Agent, `webdriver=true` or synthetic events, is enough alone. The result is the widest kind of site that would act. A few readings that no site is known to take (`beyond`) are shown for information and never scored.

Nothing is averaged, so passing most checks does not hide a clear tell, and a tell only sites with strict bot protection look for is never counted as if every site did. [`docs/results.md`](docs/results.md) has the reasoning, the judgment calls, and how the first runs against real agents came out.

## Deployment notes

- Vercel builds with the Nitro Vite plugin, which picks the `vercel` preset automatically, so no `vercel.json` is needed.
- **Agents must be able to reach run URLs.** Vercel Deployment Protection must therefore be off for the deployment you test against. Preview deployments are SSO-protected by default.
