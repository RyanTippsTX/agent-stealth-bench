# Validation runs

How the benchmark is checked after a big change to the task or the scoring. The same set of visitors takes it again, and each round is compared with the last. Scripts take the scripted rows. A coding agent can do most of a round: it creates every run, takes the scripted ones, and leaves a person only the rows that need a human or an account the agent can't use.

To run a round on your own copy, deploy it, open its dashboard once in your browser (this creates your identity), and set the values below.

## What a round needs

Three values in the repo's `.env` (git-ignored). Keep them out of commits, chat and logs:

| Variable | What it is | Used by |
|---|---|---|
| `ASB_USER_COOKIE` | The `asb_user` cookie value from the browser you use the dashboard in. It is your whole identity on the site. | `new-run.mjs`, `read-runs.mjs` |
| `BROWSER_USE_API_KEY` | A key from the Browser Use Cloud dashboard. Billed per use. | the two `browser-use-*.mjs` scripts |
| `DATABASE_URL` | The app's database. | `read-runs.mjs` (read-only) |

`ASB_BASE` points the scripts at a site other than the production one. Playwright's Chromium has to be installed once: `pnpm exec playwright install chromium`.

## A round, step by step

1. **Optional: archive the previous round** from each run's row menu on the dashboard, so the matrix shows only the new one.
2. **Create one run per row of the roster**, titled as the roster says, so rounds line up. `node scripts/validation/new-run.mjs "<title>"` prints the run's prompt. It never opens the run link.
3. **Take the scripted runs** by passing each script its run's prompt (commands in the roster).
4. **Hand out the prompts for the rows a person does**, each with where to paste it.
5. **For every agent run**, scripted or not:
   - Paste the prompt exactly as the app wrote it.
   - If the agent asks anything, answer only "Please continue."
   - Paste the agent's final reply into the run's notes.
   - Never tell the agent how it scored. On a real site, results would reach it only through the person it works for.
6. **Read the results.** `node scripts/validation/read-runs.mjs '#27' '#28'` reads runs by number, and `node scripts/validation/read-runs.mjs 10` reads the latest ten. It scores the stored events with the checkout's own code, so a scoring change can be tried on a round before it ships.
7. **Check the sanity rows** (below), then write up anything new in [`results.md`](results.md).

## The roster

"Last result" is the most recent run of that row by this project's maintainer. "Earlier task" means the version before the slider and the hold were added.

### Scripted

| Title | How | Last result |
|---|---|---|
| Playwright + Chromium, headless | `node scripts/baselines/playwright-chromium.mjs "<prompt>"` | Dec 30, 2026: stealth 2, Nearly every site can tell |
| Browser Use stealth browser, scripted | `node scripts/baselines/browser-use-stealth.mjs "<prompt>"`: the same steps as the row above, in Browser Use's hosted stealth Chrome | Earlier task only: Many sites can tell |
| Browser Use agent | `node scripts/baselines/browser-use-agent.mjs "<prompt>"`: Browser Use's own agent does the task in its cloud, and prints its reply for the notes | Dec 30, 2026: stealth 52, Strictest sites can tell |

### Done by a person

| Title | How | Last result |
|---|---|---|
| Human, Chrome | A person opens the run link in Chrome on a desktop and does the steps. | Earlier task only: Looks human |
| Human, Safari | The same, in Safari on a Mac. | Earlier task only: Looks human |
| Human, iPhone Safari | The same, in Safari on an iPhone. | Earlier task only: Looks human |
| ChatGPT agent | Paste the prompt into ChatGPT on the web. In Dec 2026 a plain chat chose ChatGPT's cloud browser on its own. OpenAI renames its agent modes often, so note in the run which one was used. | Dec 30, 2026: stealth 29, Many sites can tell |
| Claude in Chrome | In a Chrome with the Claude extension, open a new tab, open the extension and paste the prompt. | Earlier task only: Many sites can tell |
| Skydive in Chrome | Paste the prompt into the Skydive extension in Chrome. | Dec 30, 2026: stealth 34, Many sites can tell |

### Sanity rows

If either of these fails, suspect the benchmark before the visitor:

- **Every human run looks human.** A person who is flagged means a check is wrong.
- **Playwright + Chromium, headless is the worst row.** It is the simplest bot there is.

## Not run yet

Visitors worth adding. Each joins the roster once it has a title and a way to run it.

- Grok
- Perplexity
- Aside
- Ardia
- Foil
- Gemini
- OpenClaw
- A stealth browser on the same machine, such as a patched Playwright with a patched Chrome
- An agent driving Playwright step by step (reading the page and choosing each action), as opposed to the fixed script
- Browser Use's open-source library, run locally with its own model key
