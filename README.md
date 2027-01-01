# Agent Stealth Bench

**What does a website see when your AI agent takes over?** Give an agent a short browsing task, do it yourself, and compare how each visit looked to the site. The benchmark measures browser, network and interaction signals. It cannot tell you whether another website will allow or block the visit.

[Explore 11 real visits](https://agent-stealth-bench.vercel.app/benchmarks) · [Try your browser](https://agent-stealth-bench.vercel.app/signals) · [Methodology](https://agent-stealth-bench.vercel.app/methodology) · [Privacy](https://agent-stealth-bench.vercel.app/privacy)

[![Two Chrome visits matched on 62 of 65 signal statuses. Median key holds were 104.3 and 0.4 milliseconds.](public/social-comparison.png)](https://agent-stealth-bench.vercel.app/benchmarks?left=human-chrome&right=skydive&view=typing)

In one human and one Skydive visit, the IP address, User-Agent, TLS fingerprint and several browser fingerprints matched. Only the typing rhythm, key hold and mouse movement checks changed status. In [a different pair](https://agent-stealth-bench.vercel.app/benchmarks?left=human-chrome&right=browser-use-b&view=slider), two slider drags took almost the same time but followed strikingly different speed profiles.

These are selected observations from December 30–31, 2026. Each label comes from the tester. One person, a few tools and a handful of repeats give us examples to investigate. They cannot support a product ranking or an error rate. See [the results and limitations](docs/results.md).

## Run your own comparison

1. Choose **Copy prompt for my agent** on the [homepage](https://agent-stealth-bench.vercel.app/). Paste it into a browsing agent. The report updates as readings arrive. If the browser blocks clipboard access, copy the prompt from the report.
2. Choose **Try it myself** to start a separate task. Enter the displayed phrase, move the slider, then hold the button for 1.5 seconds. A task closes after submission. Each participant needs a fresh link.
3. Open **Compare this run**. Select two of your visits or one of the public examples. Explore typing gaps, slider movement and movement before clicks. Open the differing checks for supporting evidence, sources and alternative explanations.
4. Use the **Dashboard** to rename runs, keep notes, sort the matrix by dragging a grip or using its arrow keys, archive runs and delete data. The full matrix scrolls like a spreadsheet. The label you enter never affects the assessment.

**Check coverage first.** Reports distinguish completed steps, fallback submissions, incomplete visits and older completions with insufficient step data. A fallback can yield a high score even when little was measured.

### What stays private

- Opening an active task starts recording for its creator. The report includes request details, IP address, browser fingerprints, interaction events and submitted answers, including mistakes. Enter only the test phrase. Anyone with the task link can use the active task. Reading a report requires its creator's browser cookie.
- The first run sets a random HTTP-only `asb_user` cookie. The database stores its hash and each query checks ownership. Access renews the cookie for up to 400 days. There is no login or recovery flow. **Delete runs before clearing the cookie or changing hosts.** Archive keeps the data. Delete removes the run and its events, leaving the separate IP cache and creator record.
- The live [Signals](https://agent-stealth-bench.vercel.app/signals) and [Fingerprint](https://agent-stealth-bench.vercel.app/fingerprint) demos use local browser readings and create no dashboard run. Server requests can trigger an HTTPS IP lookup through ipapi.is. Results can be reused for six hours in memory or seven days in Postgres. These are reuse windows. The app has no automatic purge of old cache entries or runs.
- WebRTC is off by default. On request, Google and Cloudflare STUN servers may see a different public address. The task saves that reading for the creator. The Signals demo keeps it in the tab. Skipping adds no penalty.
- [Public benchmark links](src/routes/benchmarks.tsx) select only from the [curated sample](src/lib/reference-data.ts). There is no route from a public example to a private record. The separate Fingerprint experiment uses sensitive URL fragments for comparisons. Anyone holding one can read the included summaries.

## How the benchmark works

TanStack Start, React, Vite, Nitro, Tailwind CSS v4 and Postgres. The server connects to Supabase through `postgres`. Browsers never access the database directly.

```text
Creator cookie → users → runs → run_events
Task link → request capture + page probes → token-checked writes
Stored events → one assessed visit → signal checks → report + comparison
Curated summaries → public examples → comparison
```

- **Capture.** [The task](src/routes/r.$token.tsx) renders the steps as HTML. [Server capture](src/server/ingest.server.ts) redacts selected headers including cookies and authorization, records request and hosting metadata, and checks IP classifications and [published agent networks](src/lib/agent-ranges.ts). Pixels and a JavaScript check-in show which resources arrived. [Browser probes](src/probe) record browser features and interaction timing. Rendering and audio hashes provide context.
- **Visits.** Each page load gets a visit ID. [Analysis](src/lib/signals/context.ts) selects the visit that submitted, or the one that got furthest if none submitted. A preliminary fetch and a later browser visit stay distinct. The JavaScript submission seals the interaction snapshot. A five-second window allows delayed readings such as voices. A started task closes after five minutes of inactivity. An unopened task can wait indefinitely.
- **Completion.** The JavaScript form submits a snapshot. A plain form, a link for clients without forms and retry limits let partial attempts finish. Results show how the submission arrived. The hidden word in the phrase is accepted either way and carries no points.
- **Scoring v2.** [65 checks](src/lib/signals/index.ts) include 56 that can contribute points. The three cumulative rule sets are Core, Extended and Full. A warning adds half weight and a failure adds full weight. Missing and informational readings add nothing. The experimental **Stealth Score** summarizes the triggered sets and their points. It is a heuristic. Identity, automation and abusive use are separate questions.
- **Limits.** Proxies and middleware can change what reaches the host. The app lacks reliable original header ordering, HTTP/2 settings, TCP/IP fingerprints and other sites' account history or enforcement policies. Web Bot Auth declarations are unverified and unscored.

## Local development

Use Node 24 or newer, pnpm 12 and a disposable database. Run `pnpm install --frozen-lockfile` first. In one terminal start [PGlite](scripts/local-db.mjs). It applies every migration, checks database permissions and discards the database when stopped.

```sh
pnpm db:local
```

In another terminal, set the connection explicitly, even if a local `.env` exists.

```sh
export DATABASE_URL=postgres://postgres@127.0.0.1:54329/postgres
pnpm dev
```

Open [localhost:3000](http://localhost:3000). For a production build, stop the development server and use `pnpm build && PORT=3000 pnpm start` in that same terminal.

### Verification

Run browser checks only against the disposable database and a local app using the same connection. The scripts create and delete data. They require system Chrome. The first also uses curl. Use a third terminal from the project root.

```sh
export DATABASE_URL=postgres://postgres@127.0.0.1:54329/postgres
pnpm typecheck
pnpm test
pnpm e2e
pnpm e2e:flow
pnpm e2e:launch
```

For repeated keyboard controls, install Playwright Firefox and WebKit and run the following against the local **development** server. A production build sets Secure cookies, which require local HTTPS on WebKit.

```sh
pnpm exec playwright install firefox webkit
node scripts/validation/local-browsers.mjs http://localhost:3000
```

These scripted runs, including mobile emulation, test the flow. They do not represent human visitors or physical phones. [Baseline scripts](scripts/baselines) are optional manual experiments. Hosted tools may incur charges. [Validation helpers](scripts/validation) include a run creator and a read-only analysis tool. Set `ASB_USER_COOKIE` privately when reading your own data. Without it the reader can access runs across accounts. Never publish its output or put secrets in client variables.

### Adding a check

1. Add the definition to a [signal registry file](src/lib/signals). Include a stable ID, category, weight, first rule set, `how`, `otherCauses` and an evaluator that distinguishes missing data from a pass.
2. Add a measured observation, source or untested rationale to [the evidence index](src/lib/signals/basis.ts). Add unit tests for the intended case, plausible alternatives and missing input.
3. Update the public status snapshot deliberately. Use unavailable for unobserved checks. The [comparison tests](src/lib/comparison.test.ts) require every example to account for every signal. If the meaning of a check changes, version or refresh the sample and scoring notes.
4. For a new input, review the [probe types](src/lib/probe-types.ts), collection disclosure, privacy page and retention implications before collecting it.

### Deployment

Vercel selects the Nitro preset automatically. Apply [the migrations](supabase/migrations) in order. Set `DATABASE_URL` only on the server, using the application's backend role via the Supabase transaction pooler. See [.env.example](.env.example). Use a publicly reachable production hostname for tasks sent to remote agents. Protected previews can require authentication.

Set `VITE_SITE_URL` at build time to the public HTTPS origin for the social card. It defaults to `https://agent-stealth-bench.vercel.app`. Task links follow the request origin. Choose a hostname before sharing widely, since creator cookies do not move between hosts. The [launch notes](docs/launch.md) cover the social image, video draft and publication checks.

## Research notes

- [Results, methodology and historical measurements](docs/results.md)
- [Signal experiments and external sources](docs/advanced-signals.md)
- [Browser similarity on one test machine](docs/device-fingerprinting.md)
- [Original bot detection research](docs/bot-detection-research.md)
