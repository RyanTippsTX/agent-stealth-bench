# Launch draft

The public comparison is the easiest place to start. Visitors can explore the example without opening a task, installing software or creating an account.

## LinkedIn post

I gave an AI agent and a person the same task in Chrome. Across 65 signal checks, only three results differed.

The IP address, User-Agent, TLS fingerprint, canvas, WebGL and audio fingerprints all matched. The differences were in how the visitors used the page.

One number surprised me. The person held a typical key down for 104.3 milliseconds. Skydive in Chrome held it for 0.4 milliseconds.

Then I tried another agent. GrokBot + Aside CLI had a median hold of 95.7 milliseconds, pretty close to the human baseline. But all 19 gaps between its key presses fell between 96 and 101 milliseconds.

I built Agent Stealth Bench so anyone can explore what a website actually observes when an agent browses. You can compare 11 selected visits, give your own agent a short task, or try it yourself.

Building it also taught me how easy it is to flag the wrong thing. An early rule warned about a missing HTTP header in two Safari visits. I had assumed Safari would send it.

These are individual runs. They can’t tell us how often a tool is detected, whether a visit is abusive, or what another site will block.

Which signals change when your agent takes over?

Try it → https://agent-stealth-bench.vercel.app/benchmarks

Method → https://agent-stealth-bench.vercel.app/methodology

Source → https://github.com/RyanTippsTX/agent-stealth-bench

## Video

The silent, captioned draft is 80 seconds at 1080 × 1350, 24 fps. It uses the public sample, two local screenshots of public controls, and an illustrative task with an invented phrase. No private task URL, report, event log, real-time session recording, voice or music is included.

The following text also works as an optional voiceover or an accessible description of the charts.

| Time | Visual | Suggested narration |
|---|---|---|
| 0–7 s | 62 matching statuses and 3 differences | Can a website spot an AI in Chrome? In these two visits, 62 of 65 signal statuses matched. |
| 7–14 s | Illustrated phrase, slider and hold | I built a site where a person and an agent each enter a phrase, move a slider and hold a button. |
| 14–22 s | Matching browser readings and the actual differences table | The IP address, User-Agent, TLS and browser fingerprints matched. The differences were movement before clicks, typing rhythm and key hold time. |
| 22–31 s | Median holds and counts of gaps under 5 ms | The human held a typical key for 104 milliseconds. Skydive held it for less than one. Eighteen of its nineteen gaps were shorter than five milliseconds. |
| 31–40 s | Slider progress with a marker halfway through each visit | These two drags took almost the same time. Halfway through, the human had covered 26 percent of the distance. Browser Use had covered 54 percent. |
| 40–48 s | Sample text with an extra word in the markup | I also hid a word in the markup. Both Browser Use visits included it. Either answer works. I left that observation unscored. |
| 48–57 s | Human and GrokBot typing ranges | GrokBot held keys almost as long as the person did. But the gaps between its key presses were all between 96 and 101 milliseconds. |
| 57–65 s | Historical Safari warnings and the revised rule | A rule of mine flagged two Safari visits because I expected a header those browsers didn’t send. I corrected the rule. |
| 65–72 s | Automation and permission | An agent can be welcome. A website needs context to decide what to allow, and this score can’t predict its decision. |
| 72–80 s | Homepage controls and URL | Try your agent and then try it yourself, or explore the eleven public examples. I’d love to hear what surprised you. |

The bars under the keyboard numbers group counts by duration. They do not reconstruct the original sequence. Slider paths interpolate the public rounded percentages. The shorter study with Safari used an earlier task. [Results and limitations](results.md) gives the full context.

### Reproduce the media

Use Node 24 or newer, the locked dependencies and Playwright Chromium. The video renderer also needs an FFmpeg build with libx264. The social card renders offline. The video uses a fresh browser context and reads only public pages from a local build. Start the app [as described in the README](../README.md#local-development) first.

```sh
pnpm exec playwright install chromium
node scripts/launch/social.mjs
node scripts/launch/video.mjs http://localhost:3000 --stills
node scripts/launch/video.mjs http://localhost:3000
```

The social image is [public/social-comparison.png](../public/social-comparison.png). The video and scene previews go to `dist/launch/`, outside source control. Set `FFMPEG` to a binary path if needed. Set `VITE_SITE_URL` in the shell for a different public hostname in the final scene. Both generators use the same [curated data and local fonts](../scripts/launch/assets.mjs).

## Before publication

- Use a single production hostname. If it changes, update `VITE_SITE_URL` before the build, adjust the links in this draft and the README, and render the video again. Existing creator cookies stay on the original host.
- Once deployed, confirm the public comparison, methodology, privacy page and 1200 × 630 social card load while signed out. Check the LinkedIn preview in Post Inspector before posting.
- If recording live footage, use the public comparison in a fresh browser profile. Keep the dashboard, private task links, clipboard, browser profile, network details, and fingerprint links out of frame.
- A current human repeat, a physical phone and Claude in Chrome would add useful context. Record the task version, browser, input method, date and completion path. Keep them separate from the scripted controls and publish only reviewed summaries.
