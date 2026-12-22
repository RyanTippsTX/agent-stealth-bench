# Recognising a device across browsers

Notes behind the `/fingerprint` page: what survives a switch from Chrome to Firefox to Safari, how the demo uses it, and how far that is from a commercial cross-browser ID.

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

**Device ID**: a SHA-256 of six things that came out identical: the GPU arithmetic, processor family, operating system, time zone, screen shape and whether there is a touch screen. All three browsers produced the same ID across every run, including the Firefox private window.

**Browser ID**: a hash of everything stable in one browser, for contrast. It differed between the three browsers, and in Firefox it changed on every launch.

**Comparison**: a strict hash breaks on the first disagreement, so the softer attributes are compared instead of hashed. One browser exports its measurements in a link's fragment; the other scores each attribute and takes a weighted average.

| Attribute | Weight | Compared by |
|---|---|---|
| GPU arithmetic | 4 | All 40 rows equal, or nearly (partial agreement counts for nothing: easy sums come out the same on every GPU) |
| Installed fonts | 3 | How much of the smaller set the larger contains |
| Operating system, time zone, screen size, system voices | 2 each | Exact, voices as fonts |
| Processor family, screen shape, display colour, audio output, language, appearance settings, GPU maker | 1 each | Exact |
| Touch screen, processor cores | 0.5 each | Exact |

An attribute one browser hides is left out, not counted against the match. On the test machine the three pairs scored 93% to 100%. The two pairs with Safari lost their points to the core count and to display colour, which headless Chrome and Firefox report as plain sRGB.

The verdict then asks the network. The device attributes can only say "same model, set up the same way". The same public address on top of that makes it "same device"; a nearby one (same /24 or /64, or same provider and city) makes it "probably"; a different one leaves "same kind of device", which is as far as these measurements go.

The measurements are not stored. The server contributes the address, its provider (from the same IP-reputation lookup and cache the signals page uses) and the TLS fingerprint, and returns them to the page.

## Limits

- **One machine.** The cross-browser agreement was measured on a single Intel Mac. Windows, Linux, Apple silicon, Android and iOS are untested, and so is Brave, which randomises readbacks more aggressively.
- **Model, not unit.** Two identical laptops in the same time zone share a Device ID. Only the network and what the owner installed (fonts, voices) separate them.
- **The screen is part of the ID.** Moving a window to an external monitor changes it. The page says so when the GPU matches and the screen does not.
- **Low entropy.** Six inputs, one of them strong. This sorts visitors into device classes; it does not give each a unique number.
- **Easy to defeat on purpose.** A different time zone or a virtual display changes the ID. The demo recognises an honest returning device, not an adversary.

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

## Next steps, in order

1. Run the page on other hardware (Apple silicon, a Windows PC, a phone) and record whether the GPU signature still agrees across browsers. This is the claim the demo rests on.
2. Add WebGPU measurements. The adapter exposes limits and features the WebGL path does not, and Chrome and Safari both ship it.
3. Store fingerprints from benchmark runs and group them. Agent fleets run from shared images, so their Device IDs should repeat across unrelated users: a detection signal that needs no new probe.
4. Add a TCP fingerprint once the run page is served through our own edge (see [`advanced-signals.md`](advanced-signals.md)).

## Fast follows

Three items came up while the benchmark's signals were being extended. Each is useful only for recognising devices, so none was built with the signals; they are the next change to this page.

1. **A same-network check between two open browsers.** Two browsers whose STUN-reported addresses match are behind the same router. A direct WebRTC connection between them that settles with near-zero delay says more: the same network, or the same machine. It needs both browsers open at once and a signalling channel between them, so it cannot be compared against a stored visit, and pairing every visitor with every other is impractical. Its place is a "both open now" confirmation on the comparison view, for two snapshots the page already suspects are one device. The benchmark's WebRTC probe (`src/probe/webrtc.ts`) already gathers the candidates this would start from. No vendor write-up of this was found, so treat it as an experiment.
2. **Group stored fingerprints across runs** (step 3 below). With the benchmark's volume it would only ever fire for a few popular hosted agents, so on a run it belongs as unscored information: "this fingerprint also arrived from other addresses". One person re-running an agent must not count, which is why the match has to be across addresses.
3. **The STUN-reported address as an input.** The benchmark now stores it per run. On this page it would join the address the request came from as a second, harder to hide network hint.

## Sources

- Cao, Li, Wijmans: "(Cross-)Browser Fingerprinting via OS and Hardware Level Features", NDSS 2017. The original cross-browser result.
- Laor et al.: "DrawnApart: A Device Identification Technique based on Remote GPU Fingerprinting", NDSS 2022.
- Firefox's readback randomisation: `toolkit/components/resistfingerprinting/nsRFPService.cpp` in mozilla-central.
- WebKit's core-count bucketing: `NavigatorBase::hardwareConcurrency` in WebKit.
- SEON on per-browser IDs: https://docs.seon.io/knowledge-base/device-intelligence/true-device-id-device-identification-with-seon-device-intelligence
