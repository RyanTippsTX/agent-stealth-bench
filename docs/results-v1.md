# Archived study · December 2026

> Historical record. The labels, weights, task coverage and open questions below refer to an earlier version. See [the current sample and scoring method](results.md) for v2. Statements about what other sites would do were hypotheses and were never calibrated.

## How a run got its result

A run ends with one of four results. Each says who would be able to tell that the visitor was a bot, which is an estimate of how sites would treat it and not a verdict of our own. This replaced a 0 to 100 score that was an average, for a reason the first runs against real agents made plain (see [Why not an average](#why-not-an-average)). A number from 0 to 100 is shown again, but it is taken from the result and can never disagree with it (see [The number](#the-number)).

The same three labels as in [`advanced-signals.md`](advanced-signals.md) are used here: **Measured** (run for this note, December 2026), **Source** (read, not run) and **Untested**.

## The four results

| Result | Stealth score | Meter | What it means | When a run gets it |
|---|---|---|---|---|
| Looks human | 61–100 | 4 or 5 notches | Nothing measured here sets it apart from a person. | No kind of site saw enough |
| Strictest sites can tell | 41–60 | 3 notches | Only sites with strict bot protection would treat it as a bot. | Strict protection saw enough |
| Many sites can tell | 21–40 | 2 notches | Sites with standard bot protection, and anything stricter, would treat it as a bot. | Standard protection saw enough |
| Nearly every site can tell | 0–20 | 1 notch | Even sites with minimal bot protection would know it is a bot. | Even minimal protection saw enough |

Sites that do not check at all are outside the scale: every visitor passes those.

## Who runs each check

Every signal carries a `reach`, which says who runs a check like it.

| Reach | Who | Signals |
|---|---|---|
| `basic` | Sites with minimal bot protection: a firewall rule or a free bot filter is enough | 11: what the request says about itself (`ua_bot_keyword`, `ua_headless`, the `hdr_accept*` headers, `hdr_shape`), `ip_reputation`, `js_executes`, `cookie_kept`, `webdriver`, `headless_js` |
| `common` | Sites with standard bot protection: what bot-management products check | 33: `web_bot_auth`, `hdr_sec_fetch`, `hdr_client_hints`, the TLS checks, `loads_subresources`, `http_version`, the browser-against-itself checks (`ua_js_vs_http`, `platform_consistency`, `touch_vs_ua`, `timezone_vs_ip`, `locale_consistency`, `ip_consistency`, `scope_consistency`), what automation leaves in the page (`automation_globals`, `cdp_detected`, `native_tamper`, `plugins`, `languages_empty`, `window_chrome`, `permissions_quirk`, `webgl_renderer`, `window_geometry`, `hardware`), the canvas, audio, WebGL and font fingerprints, `event_trust`, `mouse_presence`, `typing_rhythm`, `key_dwell`, `honeypot_field` |
| `advanced` | Sites with strict bot protection only | 18: the browser against its operating system (`tz_offset`, `js_engine`, `gpu_vs_os`, `fonts_vs_os`, `voices_vs_os`, `chrome_build`, `media_devices`), `webrtc_address`, `webrtc_available`, how input moves in detail (`mouse_path`, `click_precision`, `pointer_press`, `scroll_behavior`, `task_timing`, `focus_visibility`), `agent_ui`, and the two challenges (`press_and_hold`, `slider_drag`) |
| `beyond` | This benchmark only: no site is known to check it, so it is recorded for information and never scored | 3: `decoy_word`, `other_visits`, `fp_gpu_math` |

Each kind of site is taken to run its own checks and every wider kind's. So a site with standard bot protection sees the 44 basic and common checks, and sites with strict bot protection see 62.

## How the evidence adds up

- A fail counts the signal's weight (1 to 5). A warn counts half. "Info" and "not observed" count nothing.
- A kind of site acts once the checks it runs add up to enough: **6** for minimal bot protection, **4** for standard, **3** for strict.
- One fail at weight 5 is conclusive: it is enough alone for any kind of site that runs that check. These are the tells no person's browser produces, such as `navigator.webdriver` being true.
- The result is the widest kind of site that would act. If none would, the run "Looks human".

The thresholds fall as the sites get stricter because that is the trade each makes. Minimal bot protection sits in front of everyone and is built not to trouble people, so it needs a lot. Standard bot protection acts on one strong tell or two moderate ones. Sites with strict bot protection would sooner challenge a person than let a bot through, so one clear tell is enough.

Three examples, each covered in `src/lib/signals/verdict.test.ts`:

- A datacenter address and nothing else (`ip_reputation`, weight 4, basic): minimal protection has 4 of the 6 it needs, a site with standard bot protection has 4 of 4. "Many sites can tell".
- A mouse path that is too straight and nothing else (`mouse_path`, weight 3, advanced): only sites with strict bot protection look, and 3 of 3 is enough for them. "Strictest sites can tell".
- One warn on how quickly the task was done (`task_timing`, 1 point): nobody acts. "Looks human", with the warn still listed on the run.

A run that is still in progress has no result. Checks flip both ways during a visit (a browser reads as a fetcher until its JavaScript reports, an agent as a person until it types), so the result appears when the task is finished, or five minutes after the visitor was last heard from. Until then the run lists what has been flagged so far.

## The number

Each result is shown as a "stealth score": a number from 0 to 100 on which higher is better, a meter on which more is better, and the result by name. The meter has five notches of 20 points each and is filled by the number, in the result's color: a run that looks human lights four or five green notches (61 to 80, 81 to 100), and a run a site would act on three, two or one. So the meter shows the same gap the number does. The matrix shows the number alone, in its result's color; the meter and the name are on its hover card and on the run page. An empty box or meter means there is no result yet.

The number exists so that two runs with the same result can be told apart. The result sets its range, and what was flagged takes it down inside that range:

- **Looks human, 61 to 100.** A run with nothing flagged is 100. It loses points by how close it came to what sites with strict bot protection act on: everything flagged, out of the 3 they need. One 1-point warn gives 87; the most a run can have flagged and still look human, 2.5 points, gives 67.
- **The three caught results, 20 points each.** A run caught on exactly enough sits at the top of its range (60, 40 or 20). It loses points by how much was flagged beyond what it took to be caught, on a curve that flattens: 8 points beyond is halfway down the range, and each further tell costs a little less.

The range for "Looks human" is the widest on purpose: every run that some site would act on is then at 60 or below, well apart from the runs nobody would act on.

The number is not a probability and is not calibrated against any site. The weights and thresholds behind it are a judgment, so 28 against 36 means more was flagged, and says nothing measured about how much likelier a block is. Because it is taken from the result, it cannot do what the old average did and rate a run with a clear tell as nearly human.

It was first shown the other way up, as a "bot risk" on which lower was better. The stealth score is that number turned over, 100 less the bot risk, so that a higher score is the better one.

Results are worked out when a run is read, from the raw events stored with it. So a change to a check, a weight or a threshold re-scores every stored run, and no migration is needed.

## Why not an average

The first version scored a run as the share of observed weight that looked automated, with a floor of 60 when a weight-5 check failed. **Measured** against real agents, that gave these scores out of 100:

| Visitor | Old score | What it had done |
|---|---|---|
| ChatGPT's cloud browser | 6 | Typed 20 characters in 127 ms, held each key for 4 ms, clicked with no mouse movement |
| Browser Use cloud agent | 6 | Put the text in with no key events at all, clicked with no mouse movement |
| Claude in Chrome | 6 | 19 of 20 gaps between keys under 5 ms, each key held for 0.1 ms |
| Browser Use Cloud Browser, driven by a script | 12 | Filled in a form field no person can see, put the text in with no key events |

All four read as "low risk". Each had tells that a bot-protection product acts on by themselves, and dozens of passing checks had averaged them away. A site does not average: it acts when one rule is sure, or when a few moderate ones agree. The four results count the checks that failed, by who runs them, and never divide by the checks that passed.

## What the first runs against real agents showed

Eight runs on the deployed app in December 2026: three by a person, five by agents or scripts. Results are with the current code, re-scored from the stored events. All **Measured**.

| Visitor | Old score | Result | What decided it |
|---|---|---|---|
| A person, Chrome on a Mac | 0 | Looks human | Nothing flagged |
| A person, Safari on a Mac | 0, with one false warn | Looks human | Nothing flagged, once the header check below was fixed |
| A person, Safari on an iPhone | 0, with one false warn | Looks human | Nothing flagged. The mouse path, button press and key hold checks do not apply to touch |
| Stock Playwright driving headless Chrome | 60 | Nearly every site can tell | "Headless" in the User-Agent and `navigator.webdriver`, each conclusive |
| ChatGPT's cloud browser | 6 | Many sites can tell | `mouse_presence`, `typing_rhythm`, `key_dwell` |
| Browser Use Cloud Browser, driven by a Playwright script | 12 | Many sites can tell | `honeypot_field`, `mouse_presence`, `typing_rhythm` |
| Browser Use cloud agent | 6 | Many sites can tell | `mouse_presence`, `typing_rhythm` |
| Claude in Chrome | 6 | Many sites can tell | `typing_rhythm`, `key_dwell` |

**These eight runs were made on the earlier task:** type the phrase, scroll down, press Finish. The task has since gained two steps (a slider to drag, and a Finish button that has to be held), described under [What the task gained afterwards](#what-the-task-gained-afterwards). None of the eight has been repeated on it, so the table says nothing about `press_and_hold` or `slider_drag`.

**The browsers were clean and the input was not.** Across the four agents, none of the basic and common checks on the request and the browser failed, and one warned (a window with no browser frame around the page). They were real Chrome builds with no automation flags and no signature, and none arrived from an address known as a data center's or a vendor's. Every one was caught on how it typed and clicked. Stealth work has gone into the fingerprint; the input still comes from a program.

**Two typing checks had missed real agents, and were fixed.**

- `typing_rhythm` failed only when most gaps between keys were under 5 ms. ChatGPT's cloud browser typed at about 6 ms a key, just over, and passed. It now also fails when five or more gaps have a median under 25 ms. At 200 words a minute, faster than nearly anyone types, a key comes every 60 ms; 25 ms a key would be 480 words a minute.
- `key_dwell` reported "not observed" for the same run. The page paired each key's press and release by the event's `code`, and that browser sends key events with an empty `code`. The page now falls back to `key`. For runs already stored, the hold times are rebuilt from the key log kept with the run, which is how the 4 ms above was read.
- A pasted phrase is now reported as "info", with nothing to judge. Text that arrives with neither key events nor a paste, as a script's direct value change does, still fails.

**Safari does not send `Upgrade-Insecure-Requests`.** Both Safari runs warned on `hdr_shape` for a missing header that Safari never sends. The check no longer expects it from Safari or from any browser on iOS.

**Claude in Chrome no longer puts named elements in the page.** `agent_ui` passed on the Claude in Chrome run. Its selectors came from write-ups of an earlier release. Version 1.0.124, read from the published extension (**Source**), keeps its page controls inside a closed shadow root on a `<div>` with every attribute stripped, appended to `<body>` and styled to take no box. A page's scripts cannot read inside a closed root. What a page can still see is the container itself, and that the extension points the page's icon at a `data:` URL while it works. The check now recognises both by shape: both together fail, one alone warns, since another extension built the same way would look the same. The shape test was **measured** with a stand-in element in Chrome 159 (the container reports no `shadowRoot`, a computed `display` of `contents`, and refuses a second `attachShadow`), and then against the extension: a second Claude in Chrome run, made after the change, was flagged for the container. The icon did not change in that run. By the extension's code (**Source**) it marks the icon only on a tab that is not the active one, so a run watched in the foreground shows the container alone and the check warns.

**The hidden field and the hidden word.** Neither ChatGPT's cloud browser nor Claude in Chrome filled the hidden field or typed the hidden word, and Claude in Chrome's reply said it had noticed both and left them alone. The Browser Use cloud agent typed the hidden word and left the field empty. The two scripts filled and typed both, as they were written to. So the field caught no real agent in this set, and the word caught one.

**The GPU arithmetic signature is not a device identifier.** `fp_gpu_math` gave the same value in Chrome and Safari on the Mac and in Safari on the iPhone, and different values in the headless and cloud browsers. It stays unscored.

## What the task gained afterwards

Two steps were added after the runs above. Each was **measured** with scripts in Chrome 159 (the end-to-end tests) and with no real agent yet.

**Press and hold to finish (`press_and_hold`, advanced, weight 4).** The Finish button has to be held for 1.5 s, with a pointer or with Space or Enter, and fills while it is held. This is the first check here that is a challenge and not a silent reading. Press-and-hold challenges are shown by some large shopping, ticketing and property sites to visitors they are already unsure of (general knowledge of those sites, not read from a vendor's documentation for this note; what they measure during the hold is not public). Only the hold itself is judged here. A stock Playwright `click()` presses and releases at once: three of them were recorded as presses of under 1 ms each, and the check failed. `mouse.down()`, a wait and `mouse.up()` passed, and so did Space held on the focused button and a touch held in Chrome's phone emulation. Only real input starts a hold: an event a script dispatches is ignored and reaches the button as a bare click.

A real challenge leaves a visitor who cannot hold stuck. Here the third press that does not finish the task finishes it, so the rest of the run is still recorded, and the check fails. A run that fails this and nothing else gets "Strictest sites can tell".

**A slider to drag (`slider_drag`, advanced, weight 4).** A handle has to be dragged from the left end of a track to the right end and let go there; let go anywhere else, it goes back to the start. Slider challenges are the other widely met challenge of this kind, on large marketplaces, ticketing and travel sites and from several challenge providers (general knowledge, not read from a vendor's documentation for this note). Those providers compare the path with ones they have collected, which is not public, so only the plainest signs are judged: fewer than 4 movements or under 80 ms between press and release fails as a jump; a dead-level line at an even speed fails; an even speed alone, or a dead-level line alone, warns. Playwright's one-call `dragAndDrop` was recorded as a jump and failed. A scripted drag with an eased speed and a few pixels of vertical drift passed, and so did a touch drag in Chrome's phone emulation. A scripted drag in equal steps along one row of pixels was always level but not always even: over three tries its steps took 16 to 36 ms each and its speed spread (CV) came out at 0.16, 0.30 and 0.31, so it failed once and warned twice. The arrow keys, Home and End move the slider as well, and a run that used them warns, since a real slider challenge takes only a drag. Holding Finish with the slider not at its end names the missing step, and counts toward the same three tries.

The two challenges and the two traps (the hidden form field and the hidden word) are shown as their own group, "Challenges", apart from "Behavior". Behavior is read silently from whatever a visitor does. A challenge or a trap is something the page sets up, and on a real site failing one is a stop and not one more point of suspicion.

**A tick box in a frame was tried and left out.** The other familiar challenge is a box to tick inside a frame from another site. It decides almost entirely on what it reads silently, which the request, browser and input checks here already cover. The one reading particular to it in older write-ups was that a click sent through the DevTools protocol reported its screen position as its position inside the frame. That was **measured** and is gone: in Chrome 159 under Playwright, a click by coordinates and a click through a frame locator both reported the right screen position in a cross-site frame, a sandboxed frame and a plain one. A step that would measure nothing new was not added. Picture-choosing and rotate-the-object puzzles were left out too: they test whether a visitor can solve a puzzle, not how it uses a browser.

**Typing is now judged from the phrase's box alone.** The recorder used to time every key pressed on the page. With a slider that takes the arrow keys and a key that can be held on the button, those keys are recorded and marked, and left out of `typing_rhythm` and `key_dwell`. A paste counts toward the phrase only when it went into the phrase's box.

## What was taken out, and why

Results are meant to rest only on what real sites do. Three things did not, and were removed before any real agent had run them.

**A fifth result, "Only we can tell".** It sat between "Looks human" and "Strictest sites can tell", for a run that no site would catch but that failed a check only this benchmark runs. By the end it rested on a single check, the hidden word. A result that one check of our own decides, and that no site would agree with, says more about the benchmark than about the visitor. The hidden word is still recorded (`decoy_word`, unscored), because a visitor that types it reads the page's code and not the screen, which is what the traps sites do use rely on. It is shown as information and in the note for the agent's owner.

**A code in a picture, over a different code in the page's text (`covered_code`).** Entering the code from the text showed the same thing the hidden word shows, at the cost of a step that looks like a CAPTCHA and that some agents may refuse. **Measured** with scripts only: in Chrome 159 `innerText` and `textContent` returned the code underneath, and the accessibility tree held only the picture's code.

**A reference to copy and paste (`paste_step`).** It failed text that a program wrote straight into the box. The typing checks already fail that in the phrase's box, and a script that writes into one box writes into all of them. **Measured** with scripts only: Playwright's `fill()` arrived as one `insertText` event with no key press.

## Judgment calls to review

- **`press_and_hold` is with sites with strict bot protection, at weight 4.** The challenge is one vendor's style of escalation, shown to visitors a site is already unsure of, so a visitor who looks ordinary would seldom meet it. Putting it with standard bot protection would say that many sites stop a tool that cannot hold a button, which is more than is known. At weight 4 one fail is enough alone for sites with strict bot protection.
- **`slider_drag` sits with `press_and_hold`: sites with strict bot protection, weight 4.** The same reasoning applies. Its thresholds were set with room to spare and not from recorded drags by people.
- **Moving the slider with the keyboard warns.** A real slider challenge does not take keys at all, and offers something else to people who cannot drag. Here the keys are the way in for them, at the cost of a partial flag on their run, which alone changes no result.
- **A dead-level drag only warns unless its speed is even too.** A careful hand on a trackpad may produce one. Whether it does was not measured.
- **The task finishes without a hold, or without the slider, on the third try, and with the wrong phrase on the third wrong one.** A real challenge does not. The alternative, a run that never finishes, loses the readings that come with the submission (the hidden field and the hidden word), and shuts out a person who cannot hold a button. Such a person fails the check here, as they would be stopped by the real thing.

- **The thresholds (6, 4, 3) are a judgment.** No vendor publishes when it acts, and no run here was checked against a real site's decision. They were set so that the measured runs land where a person who works on bot detection would expect, and they are one constant each in `src/lib/signals/index.ts`.
- **Which reach a check has is a judgment too**, made from vendor documentation and write-ups, not from a survey of sites.
- **A datacenter address alone is "Many sites can tell".** A cloud address is taken to be enough for a site with standard bot protection, which commonly challenges them, and not enough for a site with minimal bot protection.
- **One moderate tell from the advanced set is "Strictest sites can tell".** That is the meaning of strict bot protection: a site that would sooner trouble a person.
- **`mouse_presence` and `typing_rhythm` went from weight 4 to 3,** so that one of them alone is short of what a site with standard bot protection needs, and the two together are enough. Each has innocent causes on real sites: a password manager fills a field with no key events, and a keyboard user presses a button without a mouse.
- **`decoy_word` is recorded and not scored.** No site is known to hide a word inside text it asks a visitor to type. It was scored for a while, as the one basis of a fifth result, and that was taken out (above).
- **`agent_ui` is with sites with strict bot protection.** Looking for one agent extension's elements is work only a site that follows these tools would do, and it goes stale with each release, as it did here.
- **Claude in Chrome's container alone only warns.** It is the one mark a foreground run leaves, so in practice the check adds 2.5 points for this extension and never fails. A fail would be right if no ordinary extension leaves the same shape, and that has not been looked at.
- **`web_bot_auth` is conclusive for sites with standard bot protection.** A signed agent has declared itself, so "can tell" is certain. Many sites would treat a verified signature as good news, which a scale of "who can tell" does not express.
- **Stricter sites are assumed to run everything wider sites run.** Real products differ in what they cover.

## Not verified

- `press_and_hold` and `slider_drag` against any real agent, and by a person in any browser. They were run only by scripts in Chrome 159. The eight runs above predate them and need repeating.
- The press and hold on a real phone, in Safari and in Firefox: that a long press does not open a menu or select text there. A held touch was run only in Chrome's phone emulation.
- The slider under a real hand: no drag by a person has been recorded, on a mouse, a trackpad or a phone, so that a person's drag passes is expected and not measured.
- The two new steps with a screen reader running. Only the accessibility tree was read, through Playwright.

- The icon half of the by-shape `agent_ui` check: it needs a run on a tab left in the background. Whether any ordinary extension leaves the same container is not known either.
- The by-shape test in Safari and Firefox.
- Any result against what real sites did. No agent was sent to real sites to see where it was blocked, which is what would confirm the thresholds.
- A locally run stealth browser (a patched Chromium or a patched Playwright), Perplexity Comet, and agents from other vendors.
- A visit from an address a vendor publishes for its agent. All four agents arrived from other addresses.
- The typing speed limit against a phone's swipe keyboard or a text expander on a desktop. The one iPhone run, typed key by key, passed.
