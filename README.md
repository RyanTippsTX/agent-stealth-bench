# agent-stealth-bench

**Which AI agent + browser tool combos get detected as bots, and how can a site tell?**

You add "test subjects" (e.g. *Grok Bot + WebFetch*, *ChatGPT Agent (cloud browser)*, *Claude in Chrome*, *Browser Use*), create a run, and paste the generated prompt into the agent. The agent visits a private test page and does a tiny task: read a code, type it in, submit, scroll to the footer, and report back a confirmation code. Meanwhile the page records the same signals a bot-detection system would use. The dashboard then shows a subjects × signals matrix, a per-run drill-down with plain-language "how a site knows" explanations, a bot risk score, and a generated `SKILL.md` for the agent.

Built for a Supabase hackathon. The detection reference is in [`docs/bot-detection-research.md`](docs/bot-detection-research.md).

## Stack

TanStack Start (React, Vite, Nitro → Vercel), Tailwind CSS v4, Supabase Auth + Postgres (`@supabase/ssr` cookie sessions), and pnpm.

## Setup

```bash
pnpm install
# .env or .env.local (gitignored) with the two public values; see .env.example
#   VITE_SUPABASE_URL=
#   VITE_SUPABASE_PUBLISHABLE_KEY=
pnpm dev          # http://localhost:3000
pnpm typecheck
pnpm test          # unit tests (vitest)
pnpm build
pnpm e2e [baseUrl] # headless Chrome + curl end-to-end check (see scripts/e2e.mjs)
```

Only the **publishable** key is used. A missing env var throws a clear error on first use. The schema lives in `supabase/migrations/`.

## How it works

```
subjects ─< runs ─< run_events (raw jsonb)
```

- **Run page** `src/routes/r.$token.tsx` (public, no auth). Its server loader (`src/server/run.functions.ts`) validates the token, captures the request (headers with cookies and authorization redacted, IP, Vercel geo, any JA3/JA4 headers, and IP reputation from ipapi.is with ip-api.com as fallback, cached in memory and for 7 days in Supabase), and stores a `server_request` event. The task code and instructions are plain server-rendered HTML.
- **No-JS detection:** an `<img>` pixel, a CSS background pixel and a `<noscript>` pixel (`/api/px/<token>/*.gif` → `pixel` events). The client sends a `js_beacon` on hydration.
- **Client probes:**
  - `src/probe/fingerprint.ts`: webdriver, automation globals, the CDP console trap, native-function tampering, plugins, `window.chrome`, the permissions quirk, WebGL renderer, screen/window geometry, iframe and worker consistency, canvas/audio/WebGL hashes, and fonts.
  - `src/probe/behavior.ts`: mouse path, clicks and centre offset, `isTrusted`, keystroke timing, paste, scroll source, focus/visibility, and time-to-submit.
  - Both post to `/api/ev/<token>`.
- **Three ways to finish the task:**
  - the JS form (`/api/complete/<token>`, which includes the behavior snapshot)
  - the plain HTML `<form method=post>` (`/api/submit/<token>`)
  - `GET /api/submit/<token>?code=…` for fetch-only tools
- **Writes from anonymous visitors** go only through the token-validated `SECURITY DEFINER` RPCs (`record_run_event`, `get_run_task`, `complete_run`). Abuse guard: tokens must match `^[0-9a-f]{36}$` before any DB call, bodies are capped at 200 KB, client event kinds are allow-listed, and the DB caps each run at 3000 events.
- **Analysis** runs in app code (`src/lib/signals`), so new signals never need a migration.
- **Live demo** `src/routes/demo.tsx` (public, unlinked, `noindex`). Runs every signal on the visitor's own session: the loader returns the server's capture of the page request, the page runs the same fingerprint and behavior probes, and `analyzeLive()` (`src/lib/signals/live.ts`) feeds them through `analyzeRun()` as in-memory events. Nothing is written to the database.
- **"Did the agent really do it?"** The human pastes the code the agent reported. It is compared with the run's `confirmation_code` and stored as a `human_report` event.

## Adding a signal

Add an object to one of the arrays in `src/lib/signals/defs-*.ts`:

```ts
{
  id: 'my_signal',
  name: 'Short name',
  category: 'automation',        // identity | network | javascript | automation | consistency | fingerprint | behavior
  weight: 3,                      // 0 = informational, 5 = decisive
  how: 'How a site knows…',       // shown in drill-down, /signals and SKILL.md
  evade: 'What agents do about it…',
  evaluate(ctx) {                 // ctx: page request, all requests, pixels, jsBeacon, fingerprint, behavior, completion…
    return { status: 'fail', summary: 'one-line evidence', evidence: { … } }
  },
}
```

If it needs new raw data, add the field in `src/probe/*` and to `src/lib/probe-types.ts`. Nothing else needs to change: the matrix, drill-down, risk score and SKILL.md all read from the registry.

## Risk score

Each scored signal has a weight from 1 to 5. A fail adds its full weight and a warn adds half. The score is the share of *observed* weight that looked automated, from 0 to 100. A single decisive tell sets a floor of 60. The decisive tells are weight-5 fails such as a bot User-Agent, `webdriver=true`, automation globals, or synthetic events.

## Deployment notes

- Vercel builds with the Nitro Vite plugin, which picks the `vercel` preset automatically, so no `vercel.json` is needed.
- **Agents must be able to reach run URLs.** Vercel Deployment Protection must therefore be off for the deployment you test against. Preview deployments are SSO-protected by default.
