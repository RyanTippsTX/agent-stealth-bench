# How a run gets its result

A run ends with one of five results. Each says who would be able to tell that the visitor was a bot, which is an estimate of how sites would treat it and not a verdict of our own. This replaced a 0 to 100 risk score, for a reason the first runs against real agents made plain (see [Why not an average](#why-not-an-average)).

The same three labels as in [`advanced-signals.md`](advanced-signals.md) are used here: **Measured** (run for this note, December 2026), **Source** (read, not run) and **Untested**.

## The five results

| | Result | What it means | When a run gets it |
|---|---|---|---|
| 1 | Looks human | Nothing measured here sets it apart from a person. | No kind of site saw enough, and none of the benchmark's own checks failed |
| 2 | Only we can tell | It gave itself away only on a check that websites are not known to run. | No kind of site saw enough, but a check that only this benchmark runs failed. Today there is one such check: typing a word that is in the page's markup and never shown on screen (`decoy_word`) |
| 3 | Strictest sites can tell | Only sites with the most advanced bot detection would treat it as a bot. | The strictest sites saw enough |
| 4 | Many sites can tell | Many sites that check for bots would treat it as one. | A site with bot protection saw enough |
| 5 | Nearly every site can tell | Virtually every site that checks at all would know. | Even a basic filter saw enough |

Sites that do not check at all are outside the scale: every visitor passes those.

## Who runs each check

Every signal carries a `reach`, which says who runs a check like it.

| Reach | Who | Signals |
|---|---|---|
| `basic` | Nearly every site that checks: a firewall rule or a free bot filter is enough | 11: what the request says about itself (`ua_bot_keyword`, `ua_headless`, the `hdr_accept*` headers, `hdr_shape`), `ip_reputation`, `js_executes`, `cookie_kept`, `webdriver`, `headless_js` |
| `common` | Sites with bot protection: what bot-management products check | 33: `web_bot_auth`, `hdr_sec_fetch`, `hdr_client_hints`, the TLS checks, `loads_subresources`, `http_version`, the browser-against-itself checks (`ua_js_vs_http`, `platform_consistency`, `touch_vs_ua`, `timezone_vs_ip`, `locale_consistency`, `ip_consistency`, `scope_consistency`), what automation leaves in the page (`automation_globals`, `cdp_detected`, `native_tamper`, `plugins`, `languages_empty`, `window_chrome`, `permissions_quirk`, `webgl_renderer`, `window_geometry`, `hardware`), the canvas, audio, WebGL and font fingerprints, `event_trust`, `mouse_presence`, `typing_rhythm`, `key_dwell`, `honeypot_field` |
| `advanced` | The strictest sites only | 16: the browser against its operating system (`tz_offset`, `js_engine`, `gpu_vs_os`, `fonts_vs_os`, `voices_vs_os`, `chrome_build`, `media_devices`), `webrtc_address`, `webrtc_available`, how input moves in detail (`mouse_path`, `click_precision`, `pointer_press`, `scroll_behavior`, `task_timing`, `focus_visibility`), `agent_ui` |
| `beyond` | This benchmark only: no site is known to run it | 3: `decoy_word`, and the unscored `other_visits` and `fp_gpu_math` |

Each kind of site is taken to run its own checks and every wider kind's. So a site with bot protection sees the 44 basic and common checks, and the strictest sites see 60.

## How the evidence adds up

- A fail counts the signal's weight (1 to 5). A warn counts half. "Info" and "not observed" count nothing.
- A kind of site acts once the checks it runs add up to enough: **6** for a basic filter, **4** for a site with bot protection, **3** for the strictest sites.
- One fail at weight 5 is conclusive: it is enough alone for any kind of site that runs that check. These are the tells no person's browser produces, such as `navigator.webdriver` being true.
- The result is the widest kind of site that would act. If none would, a failed `beyond` check gives "Only we can tell", and otherwise the run "Looks human".

The thresholds fall as the sites get stricter because that is the trade each makes. A basic filter sits in front of everyone and is built not to trouble people, so it needs a lot. A bot-protection product acts on one strong tell or two moderate ones. The strictest sites would sooner challenge a person than let a bot through, so one clear tell is enough.

Three examples, each covered in `src/lib/signals/verdict.test.ts`:

- A datacenter address and nothing else (`ip_reputation`, weight 4, basic): a basic filter has 4 of the 6 it needs, a site with bot protection has 4 of 4. Result 4.
- A mouse path that is too straight and nothing else (`mouse_path`, weight 3, advanced): only the strictest sites look, and 3 of 3 is enough for them. Result 3.
- One warn on how quickly the task was done (`task_timing`, 1 point): nobody acts. Result 1, with the warn still listed on the run.

A run that is still in progress has no result. Checks flip both ways during a visit (a browser reads as a fetcher until its JavaScript reports, an agent as a person until it types), so the result appears when the task is finished, or five minutes after the visitor was last heard from. Until then the run lists what has been flagged so far.

The five results are shown by name and as a five-step meter, not as "4/5": the highest number is the worst outcome, and a bare "5/5" reads as a perfect score. The numbers are used in this note and in the code.

Results are worked out when a run is read, from the raw events stored with it. So a change to a check, a weight or a threshold re-scores every stored run, and no migration is needed.

## Why not an average

The first version scored a run as the share of observed weight that looked automated, with a floor of 60 when a weight-5 check failed. **Measured** against real agents, that gave these scores out of 100:

| Visitor | Old score | What it had done |
|---|---|---|
| ChatGPT's cloud browser | 6 | Typed 20 characters in 127 ms, held each key for 4 ms, clicked with no mouse movement |
| Browser Use cloud agent | 6 | Put the text in with no key events at all, clicked with no mouse movement |
| Claude in Chrome | 6 | 19 of 20 gaps between keys under 5 ms, each key held for 0.1 ms |
| Browser Use stealth browser, driven by a script | 12 | Filled in a form field no person can see, put the text in with no key events |

All four read as "low risk". Each had tells that a bot-protection product acts on by themselves, and dozens of passing checks had averaged them away. A site does not average: it acts when one rule is sure, or when a few moderate ones agree. The five results count the checks that failed, by who runs them, and never divide by the checks that passed.

## What the first runs against real agents showed

Eight runs on the deployed app in December 2026: three by a person, five by agents or scripts. Results are with the current code, re-scored from the stored events. All **Measured**.

| Visitor | Old score | Result | What decided it |
|---|---|---|---|
| A person, Chrome on a Mac | 0 | 1 Looks human | Nothing flagged |
| A person, Safari on a Mac | 0, with one false warn | 1 Looks human | Nothing flagged, once the header check below was fixed |
| A person, Safari on an iPhone | 0, with one false warn | 1 Looks human | Nothing flagged. The mouse path, button press and key hold checks do not apply to touch |
| Stock Playwright driving headless Chrome | 60 | 5 Nearly every site can tell | "Headless" in the User-Agent and `navigator.webdriver`, each conclusive |
| ChatGPT's cloud browser | 6 | 4 Many sites can tell | `mouse_presence`, `typing_rhythm`, `key_dwell` |
| Browser Use stealth browser, driven by a Playwright script | 12 | 4 Many sites can tell | `honeypot_field`, `mouse_presence`, `typing_rhythm` |
| Browser Use cloud agent | 6 | 4 Many sites can tell | `mouse_presence`, `typing_rhythm` |
| Claude in Chrome | 6 | 4 Many sites can tell | `typing_rhythm`, `key_dwell` |

**The browsers were clean and the input was not.** Across the four agents, none of the basic and common checks on the request and the browser failed, and one warned (a window with no browser frame around the page). They were real Chrome builds with no automation flags and no signature, and none arrived from an address known as a data center's or a vendor's. Every one was caught on how it typed and clicked. Stealth work has gone into the fingerprint; the input still comes from a program.

**Two typing checks had missed real agents, and were fixed.**

- `typing_rhythm` failed only when most gaps between keys were under 5 ms. ChatGPT's cloud browser typed at about 6 ms a key, just over, and passed. It now also fails when five or more gaps have a median under 25 ms. At 200 words a minute, faster than nearly anyone types, a key comes every 60 ms; 25 ms a key would be 480 words a minute.
- `key_dwell` reported "not observed" for the same run. The page paired each key's press and release by the event's `code`, and that browser sends key events with an empty `code`. The page now falls back to `key`. For runs already stored, the hold times are rebuilt from the key log kept with the run, which is how the 4 ms above was read.
- A pasted phrase is now reported as "info", with nothing to judge. Text that arrives with neither key events nor a paste, as a script's direct value change does, still fails.

**Safari does not send `Upgrade-Insecure-Requests`.** Both Safari runs warned on `hdr_shape` for a missing header that Safari never sends. The check no longer expects it from Safari or from any browser on iOS.

**Claude in Chrome no longer puts named elements in the page.** `agent_ui` passed on the Claude in Chrome run. Its selectors came from write-ups of an earlier release. Version 1.0.124, read from the published extension (**Source**), keeps its page controls inside a closed shadow root on a `<div>` with every attribute stripped, appended to `<body>` and styled to take no box. A page's scripts cannot read inside a closed root. What a page can still see is the container itself, and that the extension points the page's icon at a `data:` URL while it works. The check now recognises both by shape: both together fail, one alone warns, since another extension built the same way would look the same. The shape test was **measured** with a stand-in element in Chrome 159 (the container reports no `shadowRoot`, a computed `display` of `contents`, and refuses a second `attachShadow`), and then against the extension: a second Claude in Chrome run, made after the change, was flagged for the container. The icon did not change in that run. By the extension's code (**Source**) it marks the icon only on a tab that is not the active one, so a run watched in the foreground shows the container alone and the check warns.

**The hidden field and the hidden word.** Neither ChatGPT's cloud browser nor Claude in Chrome filled the hidden field or typed the hidden word, and Claude in Chrome's reply said it had noticed both and left them alone. The Browser Use cloud agent typed the hidden word and left the field empty. The two scripts filled and typed both, as they were written to. So the field caught no real agent in this set, and the word caught one.

**The GPU arithmetic signature is not a device identifier.** `fp_gpu_math` gave the same value in Chrome and Safari on the Mac and in Safari on the iPhone, and different values in the headless and cloud browsers. It stays unscored.

## Judgment calls to review

- **The thresholds (6, 4, 3) are a judgment.** No vendor publishes when it acts, and no run here was checked against a real site's decision. They were set so that the measured runs land where a person who works on bot detection would expect, and they are one constant each in `src/lib/signals/index.ts`.
- **Which reach a check has is a judgment too**, made from vendor documentation and write-ups, not from a survey of sites.
- **A datacenter address alone is result 4.** A cloud address is taken to be enough for a site with bot protection, which commonly challenges them, and not enough for a basic filter.
- **One moderate tell from the advanced set is result 3.** That is the meaning of "strictest": a site that would sooner trouble a person.
- **`mouse_presence` and `typing_rhythm` went from weight 4 to 3,** so that one of them alone is short of what a site with bot protection needs, and the two together are enough. Each has innocent causes on real sites: a password manager fills a field with no key events, and a keyboard user presses a button without a mouse.
- **`decoy_word` now fails, at weight 4, but only this benchmark runs it.** It can bring a run to "Only we can tell" and no further. It was unscored before, when there was nowhere to put a check that sites do not run.
- **`agent_ui` is with the strictest sites.** Looking for one agent extension's elements is work only a site that follows these tools would do, and it goes stale with each release, as it did here.
- **Claude in Chrome's container alone only warns.** It is the one mark a foreground run leaves, so in practice the check adds 2.5 points for this extension and never fails. A fail would be right if no ordinary extension leaves the same shape, and that has not been looked at.
- **`web_bot_auth` is conclusive for sites with bot protection.** A signed agent has declared itself, so "can tell" is certain. Many sites would treat a verified signature as good news, which a scale of "who can tell" does not express.
- **Stricter sites are assumed to run everything wider sites run.** Real products differ in what they cover.

## Not verified

- The icon half of the by-shape `agent_ui` check: it needs a run on a tab left in the background. Whether any ordinary extension leaves the same container is not known either.
- The by-shape test in Safari and Firefox.
- Any result against what real sites did. No agent was sent to real sites to see where it was blocked, which is what would confirm the thresholds.
- A locally run stealth browser (a patched Chromium or a patched Playwright), Perplexity Comet, and agents from other vendors.
- A visit from an address a vendor publishes for its agent. All four agents arrived from other addresses.
- The typing speed limit against a phone's swipe keyboard or a text expander on a desktop. The one iPhone run, typed key by key, passed.
