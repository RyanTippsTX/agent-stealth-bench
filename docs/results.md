# What changed when the agent took over?

One human visit and one Skydive visit reported matching IP addresses, User-Agent strings, JA4 TLS fingerprints, canvas, WebGL and audio fingerprints. The same signal status came back **62 times out of 65**. All three differences involved input.

[Open the interactive comparison](https://agent-stealth-bench.vercel.app/benchmarks?left=human-chrome&right=skydive&view=typing) · [Methodology](https://agent-stealth-bench.vercel.app/methodology) · [Public data](../src/lib/reference-data.ts)

| Reading | Human in Chrome | Skydive in Chrome |
|---|---:|---:|
| Median time a character key stayed down | 104.3 ms | 0.4 ms |
| Gaps under 5 ms between character presses | 0 of 20 | 18 of 19 |
| Mouse movement events | 813 | 68 |
| Scored checks evaluated | 55 of 56 | 55 of 56 |
| Steps | All three | All three |

The three checks were `key_dwell`, `typing_rhythm` and `mouse_presence`. Counting all statuses includes informational checks and unavailable readings. Restrict the comparison to checks evaluated for points in both visits and 52 of 55 matched. The underlying fingerprint matches were checked separately against the original observations. Two passing checks alone would not establish equal values. Shared readings cannot prove that the visits came from one physical computer.

## Selected visits · December 30–31, 2026

These are 11 hand-selected runs of the same three-step task with different generated phrases. Dates use US Central time. Names describe the tester's configuration. A and B identify separate observations of a named tool. We have no independent verification of which client operated a browser.

| Visit | Dec | Steps | Key hold¹ | Drag | Longest button hold | Coverage² | Score v2 |
|---|---:|---|---:|---:|---:|---:|---:|
| Human · Chrome | 31 | All | 104.3 | 847 | 1,500 | 55 | 100 |
| Skydive in Chrome | 30 | All | 0.4 | 187 | 1,500 | 55 | 34 |
| Browser Use · A | 30 | All | — | 806 | 1,500 | 54 | 52 |
| Browser Use · B | 31 | All | — | 841 | 1,500 | 54 | 51 |
| GrokBot + Aside CLI | 31 | All | 95.7 | 1,140 | 1,500 | 55 | 33 |
| ChatGPT · A | 30 | All | 14.9 | 4,164 | 1,500 | 54 | 29 |
| ChatGPT · B | 30 | All | 7.2 | 8,125 | 1,500 | 54 | 27 |
| Browserbase | 30 | Fallback | 2.4 | 837 | 835 | 54 | 26 |
| Browserbase · script | 30 | Fallback | 1.9 | 824 | 838 | 54 | 27 |
| Playwright · Chromium | 30 | Fallback | — | 81 | 0 | 53 | 2 |
| Playwright · Chrome | 30 | Fallback | — | 63 | 0 | 53 | 4 |

¹ Durations are in milliseconds. Key hold is the median for character keys in the phrase input. A dash means no usable hold measurement. A recorded zero has its own meaning. The button records success at 1,500 ms.

² Coverage counts scored checks that returned pass, warning or failure out of 56. The older task attempted WebRTC automatically. New visits skip it by default, which can reduce coverage. Scores use the [v2 rules](../src/lib/signals/index.ts).

### Three comparisons worth trying

- [Two drags, 6 ms apart](https://agent-stealth-bench.vercel.app/benchmarks?left=human-chrome&right=browser-use-b&view=slider). At the midpoint in time, the human pointer had covered 26% of its final horizontal displacement and Browser Use B had covered 54%. The plots use 21 rounded samples per completed drag, interpolated at 5% time intervals. They show horizontal progress relative to the final sample. The page draws no curve for a keyboard slide or a sparse path.
- [Two visits with a hidden word](https://agent-stealth-bench.vercel.app/benchmarks?left=browser-use-a&right=browser-use-b&view=typing). In both Browser Use visits the phrase appeared without character key presses and included an extra word present in the markup but invisible on screen. Both versions of the phrase work. That word is unscored. Its presence cannot tell us exactly how a tool read the page.
- [A similar hold, a different rhythm](https://agent-stealth-bench.vercel.app/benchmarks?left=human-chrome&right=grokbot&view=typing). The GrokBot + Aside CLI median hold was close to the human's. The gaps between successive character presses spanned just 96–101 ms, compared with 81–905 ms for the human. One summary statistic would have missed that regularity.

The [mouse view](https://agent-stealth-bench.vercel.app/benchmarks?left=human-chrome&right=chatgpt-a&view=mouse) counts movement events in the second before each eligible click. Both recorded ChatGPT A clicks had fewer than three such events. Each of the six human clicks had at least ten. Event delivery can vary with input device, load and the browser.

### What the task gained afterwards

The first version asked visitors to enter a phrase, scroll and click. The current task adds a slider and a 1.5-second hold. Keyboard navigation is supported. A keyboard slide is informational. Timings for keys outside the phrase box are excluded from typing analysis.

- **Completed all steps** requires evidence of the correct phrase, the completed slider and a full hold.
- **Completed with fallback** includes link or plain-form submissions and accepted retries that missed a step. The two Browserbase observations reached 835 and 838 ms, then used the retry fallback. Both submitted successfully without meeting the hold requirement.
- **Incomplete** means a started task closed without submission after five minutes of inactivity. An incomplete visit only gets a score when a rule set triggered.
- **Completed · steps unknown** preserves older accepted submissions when the record cannot establish all three steps.

[Visit selection and closing](../src/lib/signals/context.ts) keep the interactions from the submitting visit together. The JavaScript submit snapshot seals behavior. A delayed JavaScript check-in can arrive before the report becomes final. Delayed browser readings can settle for up to five seconds. Older requests can lack the snapshot. The public examples retain their curated statuses, while private visits are reanalyzed from stored events. Both use the current formula. A rule revision may change a score even after data collection stops.

### How to read v2

1. Check which steps the visitor attempted. A fallback that collected little evidence can earn a high score.
2. Compare shared measurements and their sources. **Measured** means an observation in the project notes. **Source** describes a documented mechanism. **Untested** marks an interpretation without a recorded example. None establishes a false-positive rate.
3. Look at the rule sets. A failure adds full weight and a warning half weight. Core triggers at 6 points, Extended at 4 and Full at 3. Each includes the preceding set. A weight-5 failure triggers any set that includes it. Unavailable and informational readings contribute zero.
4. The experimental Stealth Score describes these rules. Below all thresholds it starts at 100 and deducts `round(2 × total²)`. An isolated 1.5-point warning yields 95. Once a rule set triggers, its band and the points above its threshold determine the score. [The full calculation](https://agent-stealth-bench.vercel.app/methodology#score) includes rounding and the discontinuities at band boundaries.

The weights and cutoffs are judgment calls. They have no calibration against other sites. The benchmark treats Web Bot Auth declarations as unverified information. A client can be automated, authorized and welcome. Abuse and enforcement depend on the action and the site's policies.

## What the first runs against real agents showed

The [archived eight-visit study](results-v1.md#what-the-first-runs-against-real-agents-showed) used a shorter task and earlier scoring. It included Chrome, Safari on a Mac and an iPhone, Claude in Chrome, ChatGPT, Browser Use and scripted controls. The samples are kept separate. The early observations led to several changes.

- Both Safari visits omitted `Upgrade-Insecure-Requests`. The old rule warned about the missing header. The revised rule allows this browser difference.
- ChatGPT entered 20 characters in 127 ms. Its empty keyboard `code` values prevented hold pairing. The recorder gained a fallback and an additional typing check. Claude in Chrome had a roughly 0.1 ms key hold on this earlier task.
- Browser Use entered text without key events. A paste, text expander, assistive technology or other input method can also complicate interpretation. A detected paste is informational.
- The GPU arithmetic reading matched on two different devices. A matching hash cannot authenticate a visitor.

A later review found another attribution problem. Two page requests carried both a Vercel middleware marker and a Node.js-like TLS fingerprint. Later requests looked like ordinary browser connections. The combination suggests an intermediary. The affected header and handshake checks now abstain when both clues coincide on the page request. Address-based checks also abstain unless later requests confirm the address. This is a narrow diagnostic, and the original network path remains unconfirmed.

## Repeatability and limits

The launch check ran [three local scripted controls](../scripts/validation/local-browsers.mjs) per configuration on January 1, 2027. All twelve used direct text entry, the End key for the slider and Space for the hold. All completed the three steps, reported keyboard slider use as informational and sent zero WebRTC events.

| Playwright configuration | Runs | Scored checks per run | Scores |
|---|---:|---:|---|
| System Chrome 159 headless | 3 | 44 | 6, 6, 6 |
| Firefox 162 headless | 3 | 40 | 9, 9, 9 |
| WebKit 27.2 headless | 3 | 40 | 10, 10, 10 |
| WebKit 27.2, mobile emulation | 3 | 40 | 9, 9, 9 |

The controls used a local HTTPS production build and a disposable database. The app lacked the hosting platform's real network readings. These scripted controls test completion and repeatability. They are separate from the public observations. WebKit emulation cannot establish behavior on physical iOS hardware.

There is only one current human baseline. Additional people, real phones, assistive input and a fresh Claude in Chrome visit would broaden this study. The sample cannot measure detection rates or establish a ranking. Variations in phrases, networks, devices, browser builds, instructions and task completion can all matter.

The public data contains day-level dates, editorial labels, outcomes, signal statuses and aggregate measurements. It omits original URLs and identifiers, addresses, location, headers, fingerprint values, notes, submitted text, exact key sequences and raw pointer paths. [Tests](../src/lib/comparison.test.ts) check the allowed structure, status coverage and published examples.
