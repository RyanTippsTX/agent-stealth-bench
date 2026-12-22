# Signals beyond the first set

The hackathon version had 43 signals, mostly the ones that catch a default headless browser or a fetch tool. This note covers the 17 added since and the 3 reworked, what a complete set would contain, and what each missing piece needs: nothing, our own network edge, or someone else's data.

Three labels are used throughout:

- **Measured**: run on a test machine for this note (an Intel Mac with Chrome 159, Firefox 160 and Safari 27, Playwright 1.66, December 2026).
- **Source**: read in vendor documentation, a paper or browser source code, not run here.
- **Untested**: implemented from a source, never seen firing against the real tool.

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
| `agent_ui` | automation | Controls an agent extension injects into the page (Claude in Chrome, Perplexity Comet) | Untested |
| `js_engine` | consistency | A JavaScript engine other than the one the User-Agent implies | Measured |
| `gpu_vs_os` | consistency | A graphics driver from another operating system (Mesa under a "Mac" User-Agent) | Measured, passing case only |
| `fonts_vs_os` | consistency | A claimed operating system whose fonts are missing | Measured, passing case only |
| `tz_offset` | consistency | A spoofed time zone name over an unchanged clock | Measured, passing case only |
| `scope_consistency` (extended) | automation | A worker reporting a different time zone from the page | Measured, passing case only |
| `voices_vs_os` | consistency | Text-to-speech voices from another operating system (Apple's under a "Windows" User-Agent), or none at all where the OS always has some | Measured for Apple's voices and for the mismatch; Windows voice names from documentation; the empty case untested |
| `media_devices` | automation | No microphone, speaker or camera at all, as on a server | Measured, passing case only |
| `http_version` | network | HTTP/1.1 from a client that claims to be a current browser | Measured, passing case only |
| `fp_gpu_math` | fingerprint | Nothing by itself (weight 0): the GPU's arithmetic signature, kept for comparing runs | Measured |
| `decoy_word` | behavior | A visitor that reads the page's text or HTML and not the screen: it types a word that is in the markup but is never drawn | Measured for scripts reading `textContent` and stripped HTML; untested against real agents |
| `cookie_kept` | javascript | A client that does not send back the cookie the page set, or a submission from a different program than the one that loaded the page | Measured |
| `other_visits` | consistency | Nothing by itself (weight 0): lists other clients that opened the same link, such as a fetch before the browser | Measured |

All of them are evaluated from the raw events already stored, so they need no migration. Runs recorded before a check existed show it as "not observed" and their scores do not move.

### What the measurements showed

**The old DevTools trap is dead.** The well-known check (a getter on an Error's `stack`, passed to `console.debug`) stopped firing in Chrome 138, when V8 stopped running getters while previewing console arguments. The benchmark's `cdp_detected` had been passing every Chrome run since. Two side effects still work, and both were measured in Chrome 159: with Playwright attached, an installed `Error.prepareStackTrace` hook was called once (0 without) and an Error subclass's `name` getter was read 3 times (1 without). Open DevTools sets these off too, so the signal warns and does not fail. Tools that avoid `Runtime.enable` (Patchright, nodriver, rebrowser-patches) are reported to pass it.

**Protocol input has no duration.** Playwright's `page.click()` pressed and released in 0.1 ms. `keyboard.type()` held each key for about 1.1 ms. With `delay: 60` the hold became 62 ms, which looks human, but the next key went down 0.5 ms after the last came up, every time; people overlap keys or pause. Playwright sets pointer pressure to 0.5 as a real mouse does, but a raw `Input.dispatchMouseEvent` that leaves `force` out (as Puppeteer does, by its source) reported pressure 0 with the button down.

**Voices arrive late, and headless Chrome on a Mac has all of them.** Chrome listed its 180 system voices between 0.2 s and 1.9 s after the page loaded, in one step. Firefox listed nothing until a page first asked, then 53 voices 0.3 s to 0.8 s later, so the probe asks once at the start and reads the list again at every snapshot. An empty list counts only after 4 s on the page. Headless Chrome and the older `chrome-headless-shell` (157) both listed the same 180 voices as a normal window, so on a Mac this is no headless check. What it does catch was also measured: Chrome sent a Windows User-Agent and still listed Samantha, Albert and the rest. The claim that a Linux server lists none comes from documentation; there was no Linux machine to try.

**A word that is in the markup and nowhere else.** The task phrase has one extra word inside it, hidden with a stylesheet class (zero font size, transparent, not selectable) and marked `aria-hidden`. In Chrome 159 and Firefox 160 it took no width on screen, was missing from a copy of the selection, and was missing from the accessibility tree, while `innerText` and `textContent` both returned it. Forcing a minimum font size of 16 px in Firefox did not bring it back. The page accepts the phrase with or without the word, so nobody is turned away, and which one was typed is the signal. In the end-to-end test the script that reads the element's text types it, and so does curl with a tag-stripping regex; the run that types what is on screen does not.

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

Still open in this group, in rough order of value:

1. **Verify Web Bot Auth signatures.** Fetch the signer's key directory (`/.well-known/http-message-signatures-directory`), check the Ed25519 signature, and keep an allow-list of signers. Without this, anyone can claim to be ChatGPT. About a day of work, no new service.
2. **Verified-agent IP ranges.** OpenAI, Anthropic, Google, Perplexity and Mistral publish the addresses their agents use as JSON. A daily fetch turns "claims to be ChatGPT" into "is". No new service.
3. **Launch-flag checks.** A popup that opens without a click (`--disable-popup-blocking`) and 300 `history.replaceState` calls that all succeed (`--disable-ipc-flooding-protection`) reveal automation defaults. Both are intrusive on a real visitor's page, so they belong behind a switch.
4. **Honeypots.** A link or field no person can see, and decoy functions a script would call. This is a product decision more than a technical one: the benchmark's task page would start setting traps for the agent, and the prompt would have to stay fair.
5. **Session continuity.** The same cookie arriving with a different fingerprint, or one fingerprint across many cookies. Needs the cross-run comparison below.
6. **Cohort analysis.** Group stored runs by canvas, audio, WebGL and GPU-arithmetic hashes. Agent fleets share images, so their hashes repeat across "different" users. The data is already stored; this is a query and a view.

### Needs our own network edge

A page on Vercel sees headers in alphabetical order and nothing below TLS. These three are what large detectors lean on most, because a browser script cannot change them:

| Signal | What it tells | What it takes |
|---|---|---|
| Header order | Each HTTP client writes headers in its own order | CloudFront (`CloudFront-Viewer-Header-Order`) or Fastly in front of the app |
| HTTP/2 fingerprint | The SETTINGS frame and pseudo-header order differ between Chrome, Firefox, Safari and every library | Fastly Compute, or a self-hosted TLS terminator |
| TCP/IP fingerprint | The operating system's network stack, whatever the browser says. Catches a "Windows" User-Agent on a Linux server and most proxies | A self-hosted terminator on a machine we control |

The cheapest route is a small VPS running an open-source fingerprinting proxy (fingerproxy in Go, huginn-proxy in Rust) that terminates TLS and forwards the fingerprints to the app as headers. By its README, fingerproxy forwards JA3, JA4 and the HTTP/2 fingerprint; neither was run for this note, and header order may need adding. The benchmark's run page could be served through it while the rest stays on Vercel. One licence note: JA4 itself is BSD-licensed, while FoxIO's JA4H (HTTP) and JA4T (TCP) are under a licence that restricts commercial use, so those two would need to be our own implementation.

### Needs someone else's data

| Signal | Why it can't be built | Options |
|---|---|---|
| Residential-proxy and VPN detection | It takes a view of the whole internet: which home addresses are being rented out as exits this week | proxycheck.io (free tier of 1,000 lookups a day), IPinfo, IPQualityScore, Spur. Prices change; the residential-proxy feeds are the expensive part |
| IP reputation | Same: recent abuse seen elsewhere | The same vendors. The app already uses free lookups for datacenter and VPN flags |
| Real address behind a proxy | WebRTC makes the browser reveal its addresses to a STUN server | A public STUN server, or our own (coturn on the same VPS) |

So the answer to "would we have to integrate with third parties": only for IP intelligence, and the free tiers cover a benchmark's volume. Everything else is either already possible on Vercel or needs one small server of our own.

### Needs volume

Vendors also score things a benchmark with a few hundred runs cannot: request velocity per address, how common a fingerprint is across millions of sessions, and models trained on labelled traffic. These are out of reach by construction, and worth saying so on the page instead of approximating.

## Judgment calls to review

- **`web_bot_auth` fails at weight 5.** A signed agent is declaring itself, which for a benchmark of "does it get detected" is the most decisive result there is. A real site would treat a verified signature as good news, the opposite of a fail. If the benchmark should distinguish "detected" from "declared", this is the signal to split.
- **`cdp_detected` warns, at weight 3.** It cannot tell automation from a person with DevTools open.
- **Zero-length clicks only warn.** A trackpad tap-to-click was not measured, and if it is as short as a protocol click a fail would hit real people.
- **`agent_ui` is weight 5 and untested.** The selectors come from CHEQ's and Castle's write-ups of Claude in Chrome and Comet. They should be confirmed against the real extensions before the score depends on them.
- **`voices_vs_os` only warns on an empty list.** A Mac or Windows browser with no system voices is what a Linux server behind a spoofed User-Agent would show, but that case was not produced here, and Firefox with `privacy.resistFingerprinting` on listed none either (measured), so an empty list also means a privacy setting. A mismatch (one system's voices under another's User-Agent) fails.

- **The decoy word is hidden from the accessibility tree, on purpose.** A person using a screen reader hears what that tree says, so a word left in it would be read to them and they would type it. The cost is that an agent working from the accessibility tree is not caught, and neither is one working from screenshots. It catches readers of `innerText`, `textContent` and raw HTML.
- **`decoy_word` is weight 4, not 5.** Typing a word nobody can see is as decisive as a signal gets, but the check is new and has not met a real agent, so it does not get to floor the score at 60 yet.
- **`other_visits` is not scored.** Chat apps and link scanners fetch links too, so a second client on a link is not necessarily the agent's doing.
- **A visit without a finish is chosen by how far it got.** When nobody finished, the run is read from the visit that ran the most (behavior, then JavaScript, then subresources), and the latest of equals.

## Not verified

- Anything in Safari on the benchmark side (the fingerprint demo was checked there; see [`device-fingerprinting.md`](device-fingerprinting.md)).
- Chrome for Testing and Playwright's bundled Chromium: neither is installed here, so `chrome_build` rests on documentation.
- The failing case of `gpu_vs_os`, `fonts_vs_os`, `tz_offset` and `media_devices`, which needs a Linux container or a spoofing tool to produce.
- `voices_vs_os` on Windows, Linux, Android and iOS. Only macOS was measured; the "Microsoft …" voice names and the empty Linux list come from documentation.
- `key_dwell` and `pointer_press` on a phone. Both are skipped for touch and soft keyboards.
- `decoy_word`, `cookie_kept` and `other_visits` against any real agent. They were driven by Playwright Chrome and curl. Which agents read `innerText` or HTML, and so type the decoy, is unknown.
- The decoy word in Safari, and with a screen reader running (only the accessibility tree was read, through Playwright).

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
- fingerproxy: https://github.com/wi1dcard/fingerproxy
- JA4 and its licences: https://github.com/FoxIO-LLC/ja4
