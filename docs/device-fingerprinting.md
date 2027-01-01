# Comparing browser snapshots

The [browser similarity experiment](https://agent-stealth-bench.vercel.app/fingerprint) shows which measurements can overlap across browsers. It cannot establish the identity of a person or physical device. This note describes the original one-machine experiment and the limits of the current comparison.

## The problem

A classic browser fingerprint hashes canvas pixels, audio output, WebGL limits, fonts and the User-Agent. Almost all of that measures the browser's own code, so a second browser on the same machine gets a different hash. The vendors say so themselves: SEON's documentation states that different browsers get different IDs, and a 2026 UCSD study of Fingerprint's product found the same. A cross-browser ID has to be built from what the browsers share: the hardware, the operating system and the network.

## What survived on a test machine

One Intel Mac, measured with the page's own collector in Chrome 159, Firefox 160 (normal and private window) and Safari 27. Chrome and Firefox ran headless with the screen size set to the real one; Safari ran as installed.

| Attribute | Chrome | Firefox | Safari | Same? |
|---|---|---|---|---|
| GPU arithmetic (160 float results) | identical bits | identical bits | identical bits | Yes |
| Processor family (NaN sign bit) | x86 | x86 | x86 | Yes |
| Operating system, time zone | same | same | same | Yes |
| Screen size and shape | same | same | same | Yes |
| Audio output (sample rate, channels) | same | same | same | Yes |
| Installed fonts (105 probed) | 63 | 63, and 57 in a private window | 63 | Yes, as subsets |
| System voices | 180 | 53 | 68 | Yes, as subsets (each list sits inside the next larger) |
| GPU name | Intel UHD 630 | "Intel HD 400, or similar" | "Apple GPU" | Maker only, and not in Safari |
| Processor cores | 6 | 6 | 8 | No |
| WebGL limits | 16384 px textures | 8192 px | differs | No |
| Canvas hash | stable | new every session | differs | No |
| Audio hash, JS maths | differs | differs | differs | No |

Three things stand out.

**The GPU's arithmetic is the strongest thing that survives.** A WebGL2 shader computes sines, powers, square roots and the like, and writes the raw float bits to an integer texture. Shader maths is allowed to be approximate, so the low bits depend on the GPU and its driver. All three browsers returned the same 160 results bit for bit, while the same Chrome on a software renderer differed in 62 of them. It is measured, not reported, so hiding the GPU's name (as Safari does) does not touch it.

**Firefox's canvas noise does not reach it.** Firefox adds noise to pixels a page reads back, which is why its canvas hash changed in every session. Its source skips the noise when every pixel is the same, and the shader here computes the same value at every pixel. Firefox's own code states the rule (`// Don't randomize if all groups are uniform` in `nsRFPService.cpp`); that this is the reason the signature survives is an inference from that rule and the measurement.

**Reported values disagree where measured ones agree.** The machine has 6 physical cores and 12 threads. Chrome and Firefox report 6; Safari reports 8 (its source rounds any count of eight or more down to 8). Safari says "Apple GPU" on an Intel Mac. Anything a browser merely reports is something a browser vendor can round, bucket or hide.

## How the demo uses it

**Setup hash.** The page combines six readings that agreed in the original experiment. They are GPU arithmetic, processor family, operating system, time zone, screen shape and touch support. Many machines can produce the same value.

**Browser hash.** This broader summary also uses browser-specific readings. Network, TLS and late-arriving voices are excluded. Both hashes are short summaries. A browser update or a change of display can change a hash.

**Comparison.** The page uses a weighted average of comparable hardware and system readings. Missing values are excluded. A network number, the setup hash and the browser hash provide context and never raise the overlap percentage.

| Attribute | Weight | Compared by |
|---|---|---|
| GPU arithmetic | 4 | All 40 rows equal, or nearly (partial agreement counts for nothing: easy sums come out the same on every GPU) |
| Installed fonts | 3 | How much of the smaller set the larger contains |
| Operating system, time zone, screen size, system voices | 2 each | Exact, voices as fonts |
| Processor family, screen shape, display colour, audio output, language, appearance settings, GPU maker | 1 each | Exact |
| Touch screen, processor cores | 0.5 each | Exact |

The three pairs in the original experiment scored 93% to 100%. The current demo requires at least four comparable readings. Overlap below 70% is labeled low, 70% to below 90% partial, and 90% or higher high. These are illustrative cutoffs. The comparison has no calibration against a population of devices.

**Keep comparison links private.** A link contains sensitive summaries after the `#`, including both hashes, screen and language settings, fonts, voices, time zone and the network number. New links omit IP addresses and city names. Browsers exclude the fragment from a page request, but anyone with the link can read it. The server sees request details, may make an HTTPS IP lookup and can retain the result in a separate cache. See [Privacy](https://agent-stealth-bench.vercel.app/privacy).

## Limits

- The original cross-browser experiment covered one Intel Mac. Other devices and privacy settings can behave differently.
- Identical models with similar settings can overlap even when they belong to different people. People behind a shared gateway can have the same public address.
- Screen shape contributes to the setup hash. Moving to a different display can change it.
- One machine can have many browser profiles. An overlap score has no role in authentication or account recovery.

## What a commercial system adds

Commercial device-intelligence products advertise recognising returning devices across browsers, including private windows, from hundreds of signals per session. Those figures come from the vendors' own tests and are not audited.

The gap between such a product and this demo is roughly:

1. **More measurement of the hardware.** Arithmetic is one behaviour of a GPU. Research has gone further: DrawnApart (2022) told identical GPUs apart by timing their execution units, and AtomicIncrement (2025) is reported to do the same with WebGPU race conditions. Those identify the unit, not just the model.
2. **The network below the browser.** A system with its own edge reads the TCP/IP handshake, which the operating system produces and every browser on it shares, and can link visits by IPv6 address. This app sits behind Vercel and sees only an address and a TLS fingerprint.
3. **Matching against history.** The demo compares two snapshots with hand-set weights. A product stores every visit and matches against all of them with learned weights, so a driver update or a new monitor changes one attribute instead of the identity.
4. **Volume.** Knowing that a GPU signature is shared by 4% of visitors and a font set by 0.01% is what turns agreement into a probability. That takes traffic.

## How browsers push back

| Browser | Default behaviour seen or reported |
|---|---|
| Chrome | No defences in normal mode |
| Safari | Hides the GPU name and reports 8 cores on a 12-thread machine (both measured). Reported: hides user-installed fonts, and adds canvas and audio noise in private windows |
| Firefox | Canvas noise in every session; rounds the GPU model; hides some fonts in private windows (all measured) |
| Brave | Reported: randomises canvas, WebGL, audio, cores, voices and fonts per site and session |
| Tor Browser | Reported: every user reports the same values |

## Further validation

A useful follow-up would test multiple people on similar hardware alongside different browsers on the same machine, with consent. The experiment does not link accounts, perform live peer checks or group visitors across runs. The app uses the creator cookie for access.

## Sources

- Cao, Li, Wijmans: "(Cross-)Browser Fingerprinting via OS and Hardware Level Features", NDSS 2017. The original cross-browser result.
- Laor et al.: "DrawnApart: A Device Identification Technique based on Remote GPU Fingerprinting", NDSS 2022.
- Firefox's readback randomisation: `toolkit/components/resistfingerprinting/nsRFPService.cpp` in mozilla-central.
- WebKit's core-count bucketing: `NavigatorBase::hardwareConcurrency` in WebKit.
- SEON on per-browser IDs: https://docs.seon.io/knowledge-base/device-intelligence/true-device-id-device-identification-with-seon-device-intelligence
