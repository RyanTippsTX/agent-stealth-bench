# Bot detection research (source material)

Condensed from a ChatGPT research thread on bot-detection and anti-detection techniques
(https://chatgpt.com/share/6b1b449f-aed0-83e8-9424-27579cbc8b45). Use it as the reference for which
signals this app should measure and how to explain each one to users ("how a site knows").

**Practical priorities for this project (agent-stealth-bench):** server-side request signals (user-agent,
headers, IP/ASN class, TLS fingerprint if exposed), JavaScript execution, automation/headless indicators,
cross-layer consistency (UA vs client hints vs platform vs timezone vs IP geo), canvas/WebGL/audio
fingerprints, and pointer/keyboard/scroll behavior. Anti-detection techniques are listed so the app can
explain what agents/tools do to evade each detection.

For browser-based computer use, three questions shape the landscape. **Is this client automated? Who operates it? Is this particular action abusive?** A search crawler can be automated and verified. A user-authorized shopping agent can run an ordinary browser. A credential-stuffing campaign can become obvious from login outcomes even when every individual browser looks ordinary. Different products specialize in answering different questions.

I’ve focused on **websites, web APIs, and browser agents**, with native-mobile techniques labeled separately. The order is approximate. The first groups contain broadly deployed techniques with a clear operational use. Later groups require richer telemetry, apply to narrower settings, or have mostly research evidence. There’s no public industry-wide ranking of individual signals by effectiveness. Vendors disclose selected methods, and even published evaluations cover particular products and workloads.

## 1. Bot detection techniques

### Edge and server-side signals

These are widely useful because an operator can observe them on the first request, including on API endpoints where no page JavaScript runs.

| Technique | What it measures |
|---|---|
| Request velocity | Requests per IP, session, account, device, or endpoint over short and long windows. |
| IP reputation | Whether an address or prefix has recently participated in known abuse. |
| Network and proxy classification | Whether an address belongs to a hosting provider, consumer ISP, VPN, or known proxy network. Residential proxies make this a probabilistic signal. |
| Known-client signatures | Matches recognizable crawler, scraper, SDK, or automation-framework characteristics. |
| User-agent declaration | Reads the client’s declared identity. Useful for cooperative bots, easy for another client to claim. |
| HTTP header fingerprinting | Examines the combination, values, and ordering of headers a client sends. |
| TLS fingerprinting | JA3, JA4, and related methods summarize properties of the TLS handshake to recognize client-stack families. |
| HTTP/2 fingerprinting | Identifies characteristic protocol settings and behavior of an HTTP implementation. |
| Cross-layer consistency | Checks whether the network stack, HTTP headers, and claimed browser tell a consistent story. |
| Fingerprint cohort analysis | Measures how traffic sharing a fingerprint behaves across a population, including path diversity and browser prevalence. |
| Geographic and network history | Compares the current connection with an account’s or session’s previous locations and networks. |

### Session, application, and campaign behavior

This layer matters especially for **full-browser agents**. A browser can produce conventional network traffic while the sequence of actions, targets, and outcomes reveals automation.

| Technique | What it measures |
|---|---|
| Cookie and session continuity | Whether related requests carry coherent session state and whether a client repeatedly appears as a new session. |
| Challenge-token validation | Whether a server-issued token is valid and records a sufficiently recent challenge result. |
| Token reuse and fan-out | Whether one client token appears across an unusual number of addresses or other client contexts. |
| Account fan-out and fan-in | One source or device acting on many accounts, or many sources converging on one account. Particularly valuable at login and signup. |
| Outcome analysis | Login failures, success ratios, and other application results reveal what a population of clients is attempting. |
| Navigation-sequence analysis | Compares page transitions, previous URLs, and action order with observed user journeys. |
| Workflow-state validation | Checks whether a sensitive action has the preceding application state the workflow normally creates. |
| Resource and endpoint mix | Compares the pages, assets, and API routes requested within a session. The expected mix depends on the client and workflow. |
| Crawl breadth and repetition | Measures distinct paths, revisit patterns, and systematic coverage of a site or catalog. |
| Timing and dwell-time analysis | Looks at gaps between requests, time spent on pages, burstiness, and repeated cadence. |
| Historical baselines | Compares current activity with prior traffic for a site, endpoint, or session population. |
| Distributed campaign detection | Correlates many individually unremarkable sessions through shared targets, timing, devices, or behavioral patterns. |
| Supervised risk scoring | Combines request, session, and browser features using labeled traffic. Cloudflare says this accounts for most detections on its own platform. |

### Browser and device signals

A **fingerprint** estimates which clients resemble one another. Its value for bot detection comes from what else is known about those clients, how the fingerprint changes, and whether its components agree. A rare fingerprint alone is weak evidence of automation.

| Technique | What it measures |
|---|---|
| JavaScript execution challenge | Whether the client executes browser code and returns a verifiable result. Useful for distinguishing basic HTTP clients from browser-capable clients. |
| Automation and headless indicators | Browser-exposed indications of automation, recognizable headless environments, or automation-related extensions. An installed extension can register even while idle. |
| Browser capability testing | Probes supported web APIs and browser quirks against the capabilities expected of the claimed engine or version. |
| Display and input-device profile | Screen and viewport dimensions, pixel characteristics, and available input capabilities. |
| Locale and platform profile | Language, time zone, operating system, and other environment declarations. |
| Font and text metrics | Font availability and differences in how a browser lays out or renders text. |
| Canvas fingerprinting | Variation in rendered pixels from a drawing or text sample. |
| WebGL fingerprinting | Graphics capabilities, renderer information, and rendering differences. |
| Audio fingerprinting | Small differences in output from browser audio processing. |
| Within-session inconsistency | Detects combinations of reported attributes that disagree within one visit. This has been evaluated against commercial bot traffic. |
| Longitudinal inconsistency | Detects implausible changes in the same apparent client’s attributes over time. |
| Tampering and virtualization signals | Estimates whether browser attributes were modified or the environment is virtualized. Both also occur in legitimate traffic. |
| Device recognition and history | Combines client and server observations to link repeat visits, account creation, and previously observed outcomes. |

### Interaction, active tests, and specialized techniques

| Technique | What it measures |
|---|---|
| Pointer dynamics | Cursor trajectory, speed, pauses, and movement into click targets. Commercial SDKs collect movement data, and researchers have evaluated trajectory models. |
| Keyboard dynamics | Timing and sequence of key events during text entry. |
| Form interaction | The sequence of field interactions and edits preceding submission. |
| Scroll, wheel, and input-event analysis | Examines event streams and their relationship to visible actions. Some published results are specific to the automation driver tested. |
| Interactive CAPTCHA | Uses performance on a visual, audio, or interaction task as additional evidence. Aggregate solve rates can also reveal a campaign. |
| Computational challenges | Proof-of-work or proof-of-space tests establish that a client performed work and impose a cost per attempt. |
| Honeypot links and crawler traps | Observe requests to decoy paths that ordinary navigation would seldom reach. Cloudflare’s AI Labyrinth is a deployed example. |
| Crawler identity verification | Checks published operator IP ranges or forward-confirmed reverse DNS for a client claiming a known crawler identity. |
| Cryptographic bot authentication | Signed requests let a cooperating bot or agent prove its operator identity. This directly answers a question that fingerprinting can only estimate. |
| App and device attestation **(native mobile)** | Platform-backed signals about app authenticity, device integrity, and unusual activity. Apple App Attest and Google Play Integrity are examples. |
| Agent-specific classification **(research)** | Tries to distinguish AI-driven sessions, conventional scripts, and humans. A model can inadvertently learn the browser driver used in an experiment. |

## 2. Anti-detection techniques

These are the publicly documented **technique families**. Evidence of use is much better than evidence of market share or success rates. The first entries recur in practitioner guidance and commercial-traffic studies. The later entries include privacy techniques with legitimate uses and approaches evaluated primarily in experiments.

| Technique family | What the term means |
|---|---|
| Full-browser automation | Runs a real browser engine, which naturally executes JavaScript, renders pages, and maintains browser state. Also standard infrastructure for QA and computer use. |
| Distributed network origins | Spreads traffic over multiple network addresses. Commercial proxy networks are one documented source. |
| Residential proxying | Traffic exits through consumer ISP addresses. This complicates the interpretation of a residential network classification. |
| Distributed, low-volume activity | Partitions a workload across clients or time so that individual activity streams can look unremarkable. |
| Client impersonation | Presents the declared identity or recognizable characteristics of a different browser, application, or crawler. |
| Browser-fingerprint spoofing | Alters the environment attributes visible to a website. Researchers have measured this directly in traffic purchased from commercial bot services. |
| Coordinated profile modification | Changes multiple fingerprint attributes as a purported device profile. Internal and longitudinal consistency are distinct challenges for these systems. |
| Fingerprint randomization | Varies observable attributes to make visits harder to link. This is also a browser privacy technique. |
| Fingerprint standardization | Reduces variation so many clients expose similar values. Another technique shared with privacy-preserving browsers. |
| Fingerprint-surface reduction | Suppresses attributes or reduces measurement precision. Browser timer precision is a concrete example. |
| Scripted interaction imitation | Generates navigation, pointer movement, or other UI activity intended to resemble human interaction. |
| Human-assisted challenge completion | A person handles a challenge within a larger automated workflow. One solved challenge establishes little about the remainder of a session. |
| Automated challenge solving | Software solves an interactive task. Effectiveness depends heavily on the challenge design. |
| Interaction replay | Reuses recorded human input traces. Research distinguishes replayed cursor geometry from the wider browser event stream. |
| Learned interaction synthesis | A model generates human-like trajectories or timing. Published experiments establish feasibility on particular datasets. |

## 3. Where the products fit

| Engineering area | Representative products or tools | What engineers work on |
|---|---|---|
| Edge bot management | Cloudflare Bot Management, AWS WAF Bot Control, DataDome | Low-latency request scoring, network fingerprints, fleet-wide telemetry, campaign detection, and false positives. |
| Device and account intelligence | Fingerprint Smart Signals, Castle | Browser and mobile SDKs, device recognition, tampering signals, and account-to-device relationships. |
| Challenges and verification | Cloudflare Turnstile, HUMAN Challenge | Browser challenges, verifiable outcomes, and deciding when a user needs an interactive check. |
| Browser infrastructure and agent runtimes | Browserbase, Stagehand | Hosted browser sessions, DOM and accessibility-tree representations, screenshot grounding, and reliable action execution. |
| Agent identity | Web Bot Authentication support in AWS WAF | Signing and verifying agent requests so a site can apply policy to a known operator. |

For your startup search, **agent identity** is the most direct intersection of the two sides. A screenshot-driven agent and a DOM-driven agent differ in how they perceive a page. Neither architecture, by itself, tells the site who authorized the action. Browser infrastructure companies work on making the action reliable, detection companies infer what happened, and agent-authentication systems give the site an explicit identity to evaluate.