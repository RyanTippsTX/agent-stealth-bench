# Validation runs

The fixed set of visitors to run the benchmark against after a big change to the task or the scoring, so each round can be compared with the last. A coding agent can do most of a round. It creates every run, takes the scripted ones itself, and hands the owner only the prompts that need a person or an account it can't use.

## Before a round

The agent needs three values in the repo's `.env` (git-ignored). They are never committed, pasted in chat or printed:

| Variable | What it is | Used by |
|---|---|---|
| `ASB_USER_COOKIE` | The owner's `asb_user` cookie value, copied from the browser they use the dashboard in. It is their whole identity on the site. | `new-run.mjs`, `read-runs.mjs` |
| `BROWSER_USE_API_KEY` | A key from the Browser Use Cloud dashboard. Billed per use. | the two `browser-use-*.mjs` scripts |
| `DATABASE_URL` | The app's database. Dev, previews and production share it. | `read-runs.mjs` (read-only) |

Playwright's Chromium has to be installed once: `pnpm exec playwright install chromium`.

## A round, step by step

1. **Optional: archive the previous round** from each run's row menu on the dashboard, so the matrix shows only the new one.
2. **Create one run per row of the roster** with the title given there, so rounds line up:
   `node scripts/validation/new-run.mjs "<title>"` prints the run's prompt. It never opens the run link.
3. **Take the scripted runs** by passing each one its prompt (commands in the roster).
4. **Give the owner the prompts for the manual runs**, each with where to paste it.
5. **For every agent run** (scripted or manual):
   - Paste the prompt exactly as the app wrote it.
   - If the agent asks anything, answer only "Please continue."
   - Paste the agent's final reply into the run's notes.
   - Never tell the agent how it scored. On a real site, results would reach it only through its owner.
6. **Read the results:** `node scripts/validation/read-runs.mjs '#27' '#28'`, or `node scripts/validation/read-runs.mjs 10` for the latest ten. It scores the stored events with the checkout's own code, so a scoring change can be tried on a round before it ships.
7. **Check the sanity rows** (below), then write up anything new in [`results.md`](results.md).

## The roster

"Last result" is the run that came out most recently. A result on the earlier task (type, scroll, Finish, before the slider and the hold were added) is marked as such.

### Taken by the coding agent

| Title | How | Last result |
|---|---|---|
| Playwright + Chromium, headless | `node scripts/baselines/playwright-chromium.mjs "<prompt>"` | Dec 30: stealth 2, Nearly every site can tell |
| Browser Use stealth browser, scripted | `node scripts/baselines/browser-use-stealth.mjs "<prompt>"` (same steps as the line above, in Browser Use's hosted stealth Chrome) | Earlier task only: Many sites can tell |
| Browser Use agent | `node scripts/baselines/browser-use-agent.mjs "<prompt>"` (Browser Use's own agent does the task in its cloud; its reply goes in the notes) | Dec 30: stealth 52, Strictest sites can tell |

### Done by the owner

| Title | How | Last result |
|---|---|---|
| Human, Chrome | Open the run link in your everyday Chrome on the Mac and do the steps yourself. | Earlier task only: Looks human |
| Human, Safari | The same, in Safari on the Mac. | Earlier task only: Looks human |
| Human, iPhone Safari | The same, in Safari on an iPhone. | Earlier task only: Looks human |
| ChatGPT agent | Paste the prompt into ChatGPT on the web. On Dec 28 a plain chat chose ChatGPT's cloud browser on its own; OpenAI has since renamed its agent products, so note which mode you used. | Dec 30: stealth 29, Many sites can tell |
| Claude in Chrome | In your everyday Chrome, open a new tab, open the Claude extension and paste the prompt. Not the Claude desktop app. | Earlier task only: Many sites can tell |
| Skydive in Chrome | Paste the prompt into Skydive in Chrome. | Dec 30: stealth 34, Many sites can tell |

### Sanity rows

If either of these fails, suspect the benchmark before the visitor:

- **Every human run looks human.** A person who is flagged means a check is wrong.
- **Playwright + Chromium, headless is the worst row.** It is the simplest bot there is.

## Not run yet

Visitors the owner has named that have never been benchmarked. Add each one to the roster above once it has a title and a way to run it.

- Grok
- Perplexity
- Aside
- Ardia
- Foil
- Gemini
- OpenClaw
- A stealth browser on this machine, such as a patched Playwright with a patched Chrome
- Claude Code driving Playwright step by step (reading the page and choosing each action), as opposed to the fixed script
- Browser Use's open-source library, run on this machine with its own model key
