# agent-stealth-bench

**Which AI agent + browser tool combos get detected as bots, and how can a site tell?**

Click **Test my AI**, copy one prompt and paste it into whatever AI you use (ChatGPT, Claude, Gemini, …). No account and no setup: the prompt is the same for every product and only the test URL changes. On the private test page the AI does a tiny task: read a code, type it in, submit. Meanwhile the page records the same signals a bot-detection system would use, and labels the run by what actually showed up (cloud browser, your own browser, server-side fetcher, …).

**Test myself** runs the same task in your own browser, so you can compare what the website observes for you and for your AI. The bench is a tests × signals matrix with one row per setup; **Run again** adds a run to a row's history, **Duplicate & edit** starts a separate row from its labels. Labels (which AI product, which browsing method) are optional, autosaved, and never used in scoring. Per run there is a drill-down with "how a site knows" explanations and a bot risk score, and tests labelled with the same product get a **report** with a web-access skill for the agent.

Logging in is optional. Without it, tests belong to this browser; logging in moves them to your account.

Built for a Supabase hackathon. The detection reference is in [`docs/bot-detection-research.md`](docs/bot-detection-research.md).

## Stack

TanStack Start (React, Vite, Nitro → Vercel), Tailwind CSS v4, Postgres (Supabase-hosted, reached with the `postgres` driver), Supabase Auth for the optional login (`@supabase/ssr` cookie sessions), and pnpm.

## Setup

```bash
pnpm install
# .env (gitignored); see .env.example
#   VITE_SUPABASE_URL=              public, for auth only
#   VITE_SUPABASE_PUBLISHABLE_KEY=  public, for auth only
#   DATABASE_URL=                   server only: Postgres via the transaction pooler, as the app's backend role
pnpm dev          # http://localhost:3000
pnpm typecheck
pnpm test          # unit tests (vitest)
pnpm build
pnpm e2e [baseUrl] # headless Chrome + curl end-to-end check (see scripts/e2e.mjs)
pnpm e2e:flow [baseUrl] # the no-login flow through the UI: prompt, labels, run again, test myself, login
```

Browsers never talk to the database. The app server does all reads and writes on `DATABASE_URL` and checks ownership in its queries; the publishable key is only used for sign-in. A missing env var throws a clear error on first use. The schema lives in `supabase/migrations/`.

## How it works

```
owners ─< owner_credentials (browser secret | device id | <provider>:<user id>)
owners ─< subjects ─< runs ─< run_events (raw jsonb)
```

- **Owners, not accounts.** Every test belongs to an `owner`. A request proves which owner it is with a credential (`src/server/owner.server.ts`):
  - `browser`: a random secret in an httpOnly cookie, created with the first test. This is the default.
  - `device`: reserved for a device-ID option.
  - `auth`: `<provider>:<user id>` for a logged-in account. Supabase Auth only answers "who is logged in" (`src/server/identity.server.ts`); another provider would be another prefix.
  - Logging in links the browser's owner to the account, or merges it into the account's owner, then forgets the browser secret. Logging out leaves an empty bench.
- **Setups.** A subject is one setup: who is tested (`agent` = `Human` for Test myself, else the optional AI product label), the optional browsing method (`tool`), and a fallback name ("AI test #3", "Myself"). `src/lib/suggestions.ts` holds the suggestions and naming rules.
  - `src/lib/prompt.ts` writes the prompt. Each run stores the prompt it was given and the template version.
  - `src/lib/tiers.ts` classifies what actually visited; `src/lib/report.ts` compares setups that share a product label and builds the skill.

- **Run page** `src/routes/r.$token.tsx` (public, no auth). Its server loader (`src/server/run.functions.ts`) validates the token, captures the request (headers with cookies and authorization redacted, IP, Vercel geo, any JA3/JA4 headers, and ipapi.is IP reputation cached per instance), and stores a `server_request` event. The task code and instructions are plain server-rendered HTML.
- **No-JS detection:** an `<img>` pixel, a CSS background pixel and a `<noscript>` pixel (`/api/px/<token>/*.gif` → `pixel` events). The client sends a `js_beacon` on hydration.
- **Client probes:**
  - `src/probe/fingerprint.ts`: webdriver, automation globals, the CDP console trap, native-function tampering, plugins, `window.chrome`, the permissions quirk, WebGL renderer, screen/window geometry, iframe and worker consistency, canvas/audio/WebGL hashes, and fonts.
  - `src/probe/behavior.ts`: mouse path, clicks and centre offset, `isTrusted`, keystroke timing, paste, scroll source, focus/visibility, and time-to-submit.
  - Both post to `/api/ev/<token>`.
- **Three ways to finish the task:**
  - the JS form (`/api/complete/<token>`, which includes the behavior snapshot)
  - the plain HTML `<form method=post>` (`/api/submit/<token>`)
  - `GET /api/submit/<token>?code=…` for fetch-only tools
- **Writes from the test page** go only through the token-validated `SECURITY DEFINER` functions (`record_run_event`, `get_run_task`, `complete_run`), called by the server on its own connection. Abuse guard: tokens must match `^[0-9a-f]{36}$` before any DB call, bodies are capped at 200 KB, client event kinds are allow-listed, and the DB caps each run at 3000 events.
- **Analysis** runs in app code (`src/lib/signals`), so new signals never need a migration.
- **Signals (live)** `src/routes/signals.tsx` (public, `noindex`). Runs every signal on the visitor's own session: the loader returns the server's capture of the page request, the page runs the same fingerprint and behavior probes, and `analyzeLive()` (`src/lib/signals/live.ts`) feeds them through `analyzeRun()` as in-memory events. Nothing is written to the database.
- **"Did the agent really do it?"** The human pastes the code the agent reported. It is compared with the run's `confirmation_code` and stored as a `human_report` event.

## Adding a signal

Add an object to one of the arrays in `src/lib/signals/defs-*.ts`:

```ts
{
  id: 'my_signal',
  name: 'Short name',
  category: 'automation',        // identity | network | javascript | automation | consistency | fingerprint | behavior
  weight: 3,                      // 0 = informational, 5 = decisive
  how: 'How a site knows…',       // shown in drill-down and /signals
  evade: 'What agents do about it…',
  evaluate(ctx) {                 // ctx: page request, all requests, pixels, jsBeacon, fingerprint, behavior, completion…
    return { status: 'fail', summary: 'one-line evidence', evidence: { … } }
  },
}
```

If it needs new raw data, add the field in `src/probe/*` and to `src/lib/probe-types.ts`. Nothing else needs to change: the matrix, drill-down, risk score and the generated skill all read from the registry.

## Risk score

Each scored signal has a weight from 1 to 5. A fail adds its full weight and a warn adds half. The score is the share of *observed* weight that looked automated, from 0 to 100. A single decisive tell sets a floor of 60. The decisive tells are weight-5 fails such as a bot User-Agent, `webdriver=true`, automation globals, or synthetic events.

## Deployment notes

- Vercel builds with the Nitro Vite plugin, which picks the `vercel` preset automatically, so no `vercel.json` is needed.
- **Agents must be able to reach run URLs.** Vercel Deployment Protection must therefore be off for the deployment you test against. Preview deployments are SSO-protected by default.
