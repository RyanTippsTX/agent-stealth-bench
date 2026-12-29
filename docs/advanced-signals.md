# Signals beyond the first set

The hackathon version had 43 signals, mostly the ones that catch a default headless browser or a fetch tool. This note covers the 20 added since and the 4 reworked, what a complete set would contain, and what each missing piece needs: nothing, our own network edge, or someone else's data.

Three labels are used throughout:

- **Measured**: run on a test machine for this note (an Intel Mac with Chrome 159, Firefox 160 and Safari 27, Playwright 1.66, December 2026).
- **Source**: read in vendor documentation, a paper or browser source code, not run here.
- **Untested**: implemented from a source, never seen firing against the real tool.

How these signals turn into a run's result, and what the first runs against real agents changed, is in [`results.md`](results.md).

## What was added

| Signal | Layer | What it catches | Basis |
|---|---|---|---|
| `cdp_detected` (rebuilt) | automation | A DevTools-protocol client listening to the console: default Playwright, Puppeteer, Selenium | Measured |
| `pointer_press` | behavior | A click with no hold time, or a raw protocol click that reports zero pressure with the button down | Measured |
| `key_dwell` | behavior | Keys held for about a millisecond, or each key pressed the instant the last is released | Measured |
| `window_geometry` (extended) | automation | A window bigger than the screen it claims to be on (Playwright's default viewport) | Measured |
| `tls_vs_ua` | consistency | A TLS handshake from a different client than the User-Agent names | Measured |
| `web_bot_auth` | identity | A request signed as an agent (Web Bot Auth) | Untested |
| `chrome_build` | automation | Chrome for Testing or bare Chromium: the "for testing" brand, no H.264 or AAC | Source |
| `agent_ui` | automation | Controls an agent extension injects into the page (Claude in Chrome, Perplexity Comet) | The named elements are from write-ups and no longer match Claude in Chrome, whose container is now recognised by shape: measured with a stand-in, untested against the extension |
| `js_engine` | consistency | A JavaScript engine other than the one the User-Agent implies | Measured |
| `gpu_vs_os` | consistency | A graphics driver from another operating system (Mesa under a "Mac" User-Agent) | Measured, passing case only |
| `fonts_vs_os` | consistency | A claimed operating system whose fonts are missing | Measured, passing case only |
| `tz_offset` | consistency | A spoofed time zone name over an unchanged clock | Measured, passing case only |
| `scope_consistency` (extended) | automation | A worker reporting a different time zone from the page | Measured, passing case only |
| `voices_vs_os` | consistency | Text-to-speech voices from another operating system (Apple's under a "Windows" User-Agent), or none at all where the OS always has some | Measured for Apple's voices and for the mismatch; Windows voice names from documentation; the empty case untested |
| `media_devices` | automation | No microphone, speaker or camera at all, as on a server | Measured, passing case only |
| `http_version` | network | HTTP/1.1 from a client that claims to be a current browser | Measured, passing case only |
| `fp_gpu_math` | fingerprint | Nothing by itself (weight 0): the GPU's arithmetic signature, kept for comparing runs | Measured |
| `honeypot_field` | behavior | A visitor that fills in a form field no person can see or reach | Measured for a script that fills every field and for curl posting every field; the three real agents run so far left it empty |
| `decoy_word` | behavior | A visitor that types a word that is in the markup but is never drawn, so it read the page's text or HTML and not the screen. No site is known to check this, so it counts only toward "Only we can tell" | Measured for scripts reading `textContent` and stripped HTML; one of the three real agents run so far typed it |
| `press_and_hold` | behavior | A visitor that cannot hold the Finish button down: it clicks, or sends a click with no press at all. The press-and-hold challenge some large sites show | Measured with scripts in Chrome 159 for a click, a mouse hold and a key hold; no real agent yet ([`results.md`](results.md)) |
| `slider_drag` | behavior | A visitor that cannot drag a slider to the end of its track, or does it as a program does: a jump from one end to the other, or a level line at one speed. The slider challenge some large sites show | Measured with scripts in Chrome 159 for a one-call drag, an eased drag, a touch drag and the arrow keys; no real agent and no person yet ([`results.md`](results.md)) |
| `covered_code` | behavior | A visitor that enters the code in the text under a picture and not the code the picture shows. No site is known to check this, so it counts only toward "Only we can tell" | Measured for scripts reading `textContent` and stripped HTML; no real agent yet |
| `paste_step` | behavior | A reference that a program wrote into its box when the page asked for a copy and a paste. No site is known to check this, so it counts only toward "Only we can tell" | Measured for a copy and paste and for Playwright's `fill()`; no real agent yet, and not on a phone |
| `webrtc_address` | consistency | Web traffic that goes through a proxy or VPN: a STUN server sees the browser on a different network than the page request came from | The probe measured in Chrome and Firefox; the comparison measured with made-up addresses only |
| `webrtc_available` | automation | Nothing by itself (weight 0): WebRTC switched off, or no STUN answer | Measured |
| `ip_reputation` (extended) | network | An address an AI vendor publishes as its own agent's, fetcher's or crawler's | The ten lists fetched and parsed; the naming measured with one address from one list |
| `cookie_kept` | javascript | A client that does not send back the cookie the page set, or a submission from a different program than the one that loaded the page | Measured |
| `other_visits` | consistency | Nothing by itself (weight 0): lists other clients that opened the same link, such as a fetch before the browser | Measured |

All of them are evaluated from the raw events already stored, so they need no migration. Runs recorded before a check existed show it as "not observed" and their results do not move.

### What the measurements showed

**The old DevTools trap is dead.** The well-known check (a getter on an Error's `stack`, passed to `console.debug`) stopped firing in Chrome 138, when V8 stopped running getters while previewing console arguments. The benchmark's `cdp_detected` had been passing every Chrome run since. Two side effects still work, and both were measured in Chrome 159: with Playwright attached, an installed `Error.prepareStackTrace` hook was called once (0 without) and an Error subclass's `name` getter was read 3 times (1 without). Open DevTools sets these off too, so the signal warns and does not fail. Tools that avoid `Runtime.enable` (Patchright, nodriver, rebrowser-patches) are reported to pass it.

**Protocol input has no duration.** Playwright's `page.click()` pressed and released in 0.1 ms. `keyboard.type()` held each key for about 1.1 ms. With `delay: 60` the hold became 62 ms, which looks human, but the next key went down 0.5 ms after the last came up, every time; people overlap keys or pause. Playwright sets pointer pressure to 0.5 as a real mouse does, but a raw `Input.dispatchMouseEvent` that leaves `force` out (as Puppeteer does, by its source) reported pressure 0 with the button down.

**Voices arrive late, and headless Chrome on a Mac has all of them.** Chrome listed its 180 system voices between 0.2 s and 1.9 s after the page loaded, in one step. Firefox listed nothing until a page first asked, then 53 voices 0.3 s to 0.8 s later, so the probe asks once at the start and reads the list again at every snapshot. An empty list counts only after 4 s on the page. Headless Chrome and the older `chrome-headless-shell` (157) both listed the same 180 voices as a normal window, so on a Mac this is no headless check. What it does catch was also measured: Chrome sent a Windows User-Agent and still listed Samantha, Albert and the rest. The claim that a Linux server lists none comes from documentation; there was no Linux machine to try.

**A word that is in the markup and nowhere else.** The task phrase has one extra word inside it, hidden with a stylesheet class (zero font size, transparent, not selectable) and marked `aria-hidden`. In Chrome 159 and Firefox 160 it took no width on screen, was missing from a copy of the selection, and was missing from the accessibility tree, while `innerText` and `textContent` both returned it. Forcing a minimum font size of 16 px in Firefox did not bring it back. The page accepts the phrase with or without the word, so nobody is turned away, and which one was typed is the signal. In the end-to-end test the script that reads the element's text types it, and so does curl with a tag-stripping regex; the run that types what is on screen does not.

**A field nobody can fill in.** The task form has a second text field, labelled "Confirm your answer", that is drawn 9,800 px off the left edge inside a 1 px box, has `tabindex="-1"` and sits under `aria-hidden`. This is the honeypot forms have carried for years. In Chrome 159 it was missing from the accessibility tree, Tab never landed on it (from the last box it goes straight to the Finish button), and the page did not scroll sideways. Playwright still counts it as visible and fills it without complaint, which is the point: in the end-to-end test a script that fills every text field in the form fills this one, and so does curl posting every field, while the run that clicks the visible field leaves it empty. The value goes with the submission and changes nothing else, so nobody is turned away. With this in place the decoy word above stopped counting toward how sites would treat a run: the field is the check real sites run, the word is this project's own variation on it.

**What a STUN server sees.** The page gathers WebRTC candidates against two public STUN servers and reads the address they report, without making a connection. Measured on the test machine:

| Browser and setting | Result |
|---|---|
| Chrome 159, headless and headed | One address, about 1.5 s after load |
| Firefox 160 | One address, 0.1 s after load |
| Chrome with an HTTP proxy set for all web traffic (20 requests went through it) | Still one address: the STUN packet did not go through the proxy |
| Chrome with `webrtc.ip_handling_policy` set to `disable_non_proxied_udp` in the profile | No candidates at all; gathering ended after 1.5 s |
| Firefox with `media.peerconnection.ice.proxy_only` | No candidates; the probe gave up at 3 s |
| Firefox with `media.peerconnection.enabled` off | No `RTCPeerConnection` |

The third row is why the check works: a browser sent through a proxy still reveals the address of the machine it runs on. The fourth is the counter-measure, and it leaves the browser with no WebRTC answer, which is what `webrtc_available` reports. Chrome's `--force-webrtc-ip-handling-policy` switch changed nothing in Chrome 159.

The server compares the reported address with the one the page request came from: the same address passes (IPv6 by /64), another address on the same network (same AS number) passes because carrier NAT and dual-stack lines do that, and another network warns and names both. That comparison was measured only with made-up readings between public infrastructure addresses, because the test machine has one public address and no proxy to put in front of it. A mismatch never fails: a person on a VPN or a company proxy sets it off too.

**Vendors publish where their agents come from.** Fetched and read on 2026-12-22:

| Vendor | Services listed (prefixes) | Where |
|---|---|---|
| Anthropic | Claude-Agent, its hosted agent browser (66); Claude-User (15); Claude-SearchBot (14); ClaudeBot (14) | `claude.com/.well-known/sail`, a TOML file in the SAIL draft format |
| OpenAI | ChatGPT-User (364); OAI-SearchBot (39); GPTBot (18) | Three JSON files on `openai.com` |
| Google | Google-Agent, agents hosted by Google (20); its user-triggered fetchers (504) | Two JSON files on `developers.google.com` |
| Perplexity | Perplexity-User (10); PerplexityBot (21) | Two JSON files on `perplexity.ai` |
| Mistral | MistralAI-User (4) | One JSON file |
| DuckDuckGo | DuckAssistBot (486) | One JSON file |

The app downloads them at runtime, keeps each for a month in Postgres, and checks the page request's address against them; a match names the service in `ip_reputation` and fails it. In a local run all ten downloaded in half a second, and a request from the first address on the ChatGPT-User list was reported as "A published address of OpenAI's ChatGPT-User". Two limits. OpenAI's agent browser publishes no addresses (it signs its requests, and OpenAI's own SAIL file lists only its connector addresses), and hosted browser services publish none. And these addresses are in datacenters, which the reputation lookup already fails, so the lists mostly add the name.

**One link, several clients.** A run used to be read as one client: the first page request, the last fingerprint and the longest behavior recording, wherever they came from. For an agent that fetched the link with an HTTP tool and then opened a browser, that paired the fetch tool's request headers with the browser's JavaScript readings. Each page load now has an id that everything it sends carries, and the run is assessed from the visit that finished the task. In the end-to-end test a link fetched by curl and then completed in Chrome reads as Chrome, with curl listed under `other_visits`.

The effect on the existing end-to-end test: its "humanized Playwright" run passes every behavior signal from the first set (curved mouse path, off-centre clicks, uneven typing gaps) and now fails `key_dwell` and warns on `pointer_press`.

**TLS fingerprints are coarser than the write-ups suggest.** Read from this app's own Vercel deployment:

| Client | JA4 |
|---|---|
| Chrome 159 | `t13d1517h2_8daaf6152771_cb7bf5808d99` |
| Firefox 160 | `t13d1517h2_8daaf6152771_3cbfd9057e0d` |
| Apple's network stack (as Safari uses) | `t13d2013h2_a09f3c656075_7f0f34a4126d` |
| curl 8.7 | `t13d4907h2_0d8feac7bc37_7395dae3b2f3` |
| Node 26 `fetch` | `t13d5212h1_b262b3658495_8e6e362c5eac` |
| Python `urllib` | `t12d380500_10ed599f3404_67a080e8974e` |

Current Firefox shares Chrome's cipher list, so the middle section no longer separates them (older references say it does). `tls_vs_ua` therefore fails only when the handshake is a known library or a different browser family, and warns on a browser-shaped handshake it does not recognise. A library that copies Chrome's handshake (curl_cffi, tls-client) passes: a TLS fingerprint only catches clients that do not try.

## A complete set

What a commercial detector looks at, by layer, and where this project stands.

### Needs nothing new

| Signal | Status |
|---|---|
| User-Agent, header set, client hints, fetch metadata | Had |
| JavaScript runs, subresources load | Had |
| `navigator.webdriver`, automation globals, tampered native functions | Had |
| Headless tells: plugins, `window.chrome`, permissions, software GPU | Had |
| DevTools-protocol side effects | Added (rebuilt) |
| Iframe, worker and page agree | Had, extended |
| User-Agent against platform, touch, languages, time zone, IP location | Had |
| User-Agent against JS engine, graphics driver, fonts, clock | Added |
| Browser build and codecs, media devices | Added |
| Mouse path, click position, typing rhythm, scroll source, focus | Had |
| Press and key hold times, pointer pressure | Added |
| Agent extension controls in the page | Added |
| TLS fingerprint against the User-Agent | Added (Vercel provides JA4 on every plan) |
| Declared agents: Web Bot Auth headers | Added, signature not verified |
| Vendors' published agent addresses | Added |
| A form honeypot | Added |
| A press-and-hold challenge | Added: hold Finish for 1.5 s, by pointer or key |
| A slider challenge | Added: drag a handle to the end of its track; the path and timing are judged |
| A tick box in a frame | Left out: it would measure nothing the other checks do not ([`results.md`](results.md)) |
| The address behind a proxy, from WebRTC | Added, with public STUN servers; untested against a real proxy |

Still open in this group, in rough order of value:

1. **Verify Web Bot Auth signatures.** Fetch the signer's key directory (`/.well-known/http-message-signatures-directory`), check the Ed25519 signature, and keep an allow-list of signers. Without this, anyone can claim to be ChatGPT. About a day of work, no new service.
2. **Launch-flag checks.** A popup that opens without a click (`--disable-popup-blocking`) and 300 `history.replaceState` calls that all succeed (`--disable-ipc-flooding-protection`) reveal automation defaults. Both are intrusive on a real visitor's page, so they belong behind a switch.
3. **More honeypots.** The form field is in. A link no person can see and decoy functions a script would call are not.
4. **Session continuity.** The same cookie arriving with a different fingerprint, or one fingerprint across many cookies. Needs the cross-run comparison below.
5. **Cohort analysis.** Group stored runs by canvas, audio, WebGL and GPU-arithmetic hashes. Agent fleets share images, so their hashes repeat across "different" users. The data is already stored; this is a query and a view.

### Needs our own network edge

A page on Vercel sees headers in alphabetical order and nothing below TLS. The first three are what large detectors lean on most, because a browser script cannot change them:

| Signal | What it tells | What it takes |
|---|---|---|
| Header order | Each HTTP client writes headers in its own order | CloudFront (`CloudFront-Viewer-Header-Order`) or Fastly in front of the app |
| HTTP/2 fingerprint | The SETTINGS frame and pseudo-header order differ between Chrome, Firefox, Safari and every library | Fastly Compute, or a self-hosted TLS terminator |
| TCP/IP fingerprint | The operating system's network stack, whatever the browser says. Catches a "Windows" User-Agent on a Linux server and most proxies | A self-hosted terminator on a machine we control |
| Handshake round-trip time | How long the connection's opening exchange took. It only reaches the nearest hop, so a gap against the delay the page measures suggests a proxy in between. A noisy hint, not measured for this note | The same terminator can time it; without one, a Cloudflare Worker on a side domain reports a similar figure |

The cheapest route is a small VPS running an open-source fingerprinting proxy (fingerproxy in Go, huginn-proxy in Rust) that terminates TLS and forwards the fingerprints to the app as headers. By its README, fingerproxy forwards JA3, JA4 and the HTTP/2 fingerprint; neither was run for this note, and header order may need adding. The benchmark's run page could be served through it while the rest stays on Vercel. One licence note: JA4 itself is BSD-licensed, while FoxIO's JA4H (HTTP) and JA4T (TCP) are under a licence that restricts commercial use, so those two would need to be our own implementation.

### Needs someone else's data

| Signal | Why it can't be built | Options |
|---|---|---|
| Residential-proxy and VPN detection | It takes a view of the whole internet: which home addresses are being rented out as exits this week | proxycheck.io (free tier of 1,000 lookups a day), IPinfo, IPQualityScore, Spur. Prices change; the residential-proxy feeds are the expensive part |
| IP reputation | Same: recent abuse seen elsewhere | The same vendors. The app already uses free lookups for datacenter and VPN flags |

So the answer to "would we have to integrate with third parties": only for IP intelligence, and the free tiers cover a benchmark's volume. Everything else is either already possible on Vercel or needs one small server of our own.

### Needs volume

Vendors also score things a benchmark with a few hundred runs cannot: request velocity per address, how common a fingerprint is across millions of sessions, and models trained on labelled traffic. These are out of reach by construction, and worth saying so on the page instead of approximating.

## Judgment calls to review

- **`web_bot_auth` fails at weight 5.** A signed agent is declaring itself, which for a benchmark of "does it get detected" is the most decisive result there is. A real site would treat a verified signature as good news, the opposite of a fail. If the benchmark should distinguish "detected" from "declared", this is the signal to split.
- **`cdp_detected` warns, at weight 3.** It cannot tell automation from a person with DevTools open.
- **Zero-length clicks only warn.** A trackpad tap-to-click was not measured, and if it is as short as a protocol click a fail would hit real people.
- **`agent_ui` is weight 5 and its named selectors are stale for Claude in Chrome.** They come from CHEQ's and Castle's write-ups of Claude in Chrome and Comet. A run with Claude in Chrome 1.0.124 passed, because the extension now keeps its controls in a closed container; the check was extended to recognise that container by shape, which is untested against the extension ([`results.md`](results.md)). Comet's selectors are still unconfirmed.
- **`voices_vs_os` only warns on an empty list.** A Mac or Windows browser with no system voices is what a Linux server behind a spoofed User-Agent would show, but that case was not produced here, and Firefox with `privacy.resistFingerprinting` on listed none either (measured), so an empty list also means a privacy setting. A mismatch (one system's voices under another's User-Agent) fails.

- **The decoy word is hidden from the accessibility tree, on purpose.** A person using a screen reader hears what that tree says, so a word left in it would be read to them and they would type it. The cost is that an agent working from the accessibility tree is not caught, and neither is one working from screenshots. It catches readers of `innerText`, `textContent` and raw HTML.
- **`decoy_word` counts only as a check of our own.** No site is known to hide a word inside text it asks a visitor to type, and a result is meant to estimate what sites do. Typing the word fails the check, which can bring a run to "Only we can tell" and no further.
- **`honeypot_field` is weight 4, not 5.** A filled honeypot gets a submission dropped on a site that has one, but not every form has one. At weight 4 it is enough alone for a site with bot protection and not conclusive for the rest.
- **The honeypot is hidden from the accessibility tree too,** for the same reason as the decoy word: a screen reader user would otherwise be offered the field. An agent working from that tree or from screenshots passes, which is the right answer for it.
- **`webrtc_address` warns and never fails, at weight 3.** A VPN, a company proxy and probably iCloud Private Relay all put web traffic on a different network than the machine, and the people behind them are people. It passes on a matching AS number, so two addresses of one carrier are not a mismatch.
- **`webrtc_available` is not scored.** Privacy-minded browsers and some company networks block WebRTC. It reports "info".
- **The WebRTC probe contacts two third parties.** The visitor's browser sends one packet each to Google's and Cloudflare's public STUN servers, and the address they report is stored with the run. That address is the visitor's real one even behind a VPN, which is the purpose, and is worth saying on the page.
- **A published agent address fails `ip_reputation` whatever the lookup says.** The lists also cover crawlers and search bots, which no benchmark run should come from, so a match is reported by name without sorting agents from crawlers.
- **`other_visits` is not scored.** Chat apps and link scanners fetch links too, so a second client on a link is not necessarily the agent's doing.
- **A visit without a finish is chosen by how far it got.** When nobody finished, the run is read from the visit that ran the most (behavior, then JavaScript, then subresources), and the latest of equals.

## Not verified

- Automation in Safari. A person has since run the task in Safari on a Mac and on an iPhone ([`results.md`](results.md)); no agent or script has.
- Chrome for Testing and Playwright's bundled Chromium: neither is installed here, so `chrome_build` rests on documentation.
- The failing case of `gpu_vs_os`, `fonts_vs_os`, `tz_offset` and `media_devices`, which needs a Linux container or a spoofing tool to produce.
- `voices_vs_os` on Windows, Linux, Android and iOS. Only macOS was measured; the "Microsoft …" voice names and the empty Linux list come from documentation.
- `key_dwell` and `pointer_press` on a phone. Both are skipped for touch and soft keyboards.
- `press_and_hold`, `slider_drag`, `covered_code` and `paste_step` against any real agent or any person: they were run by scripts only, and the judgment calls and open questions for them are in [`results.md`](results.md).
- `decoy_word`, `honeypot_field`, `cookie_kept` and `other_visits` against more than three real agents. Of ChatGPT's cloud browser, the Browser Use cloud agent and Claude in Chrome, one typed the decoy word and none filled the hidden field ([`results.md`](results.md)).
- `webrtc_address` against a real proxy or VPN, on a mobile network, and through the deployed app: locally every request comes from 127.0.0.1, so the comparison ran only on made-up readings. Whether the deployment ever sees an IPv6 request address is not known either.
- The WebRTC probe in Safari and on a phone.
- A visit from a vendor-hosted agent. The address lists were parsed and matched against addresses taken from them, not against a live agent.
- How long the first page load of a month waits for the ten list downloads on the deployed app. Locally it was half a second; the wait is capped at 3 s.
- The decoy word and the hidden field in Safari, and with a screen reader running (only the accessibility tree was read, through Playwright).

## Sources

- V8 change that ended the console getter trap: https://chromiumdash.appspot.com/commit/61a907540d4c1dda4733476e54c977910f31041d
- The two side effects that still work: https://github.com/rebrowser/rebrowser-bot-detector
- Pointer pressure in Blink: https://chromium.googlesource.com/chromium/src/+/refs/heads/main/third_party/blink/renderer/core/events/pointer_event_factory.cc
- Agent typing measurements (FP-Agent): https://arxiv.org/html/2605.01247v1
- Claude in Chrome page elements: https://cheq.ai/blog/the-cyborg-session-reversing-detecting-claude-ai-agent-chrome-extension/
- Comet page elements: https://castle.io/blog/from-detection-to-trust-the-evolving-challenge-of-ai-bot-authentication/
- Vercel TLS fingerprint headers: https://vercel.com/docs/security/tls-fingerprints
- CloudFront viewer headers: https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/adding-cloudfront-headers.html
- Web Bot Auth draft: https://datatracker.ietf.org/doc/draft-ietf-webbotauth-httpsig-protocol/
- Anthropic's crawlers and hosted browsers: https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler
- OpenAI's bots and their address files: https://developers.openai.com/api/docs/bots
- OpenAI's agent browser signs its requests: https://developers.openai.com/commerce/agent-access
- Google-Agent and Google's address files: https://developers.google.com/crawling/docs/crawlers-fetchers/google-agent
- Perplexity's bots: https://docs.perplexity.ai/guides/bots
- Mistral's bots: https://docs.mistral.ai/robots
- fingerproxy: https://github.com/wi1dcard/fingerproxy
- JA4 and its licences: https://github.com/FoxIO-LLC/ja4
