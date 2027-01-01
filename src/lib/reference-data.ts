import type { BehaviorSummary } from './behavior-summary'
import type { SignalStatus } from './signals/types'

/**
 * Frozen, manually selected observations from the three-step task, Dec 30–31, 2026
 * (Central time). Only day, editorial labels, status IDs and aggregate measurements.
 * No connection to the private runs. Missing or future checks never default to pass.
 */
type Checks = Partial<Record<SignalStatus, string[]>>
interface Example {
  slug: string
  name: string
  setup: string
  day: string
  outcome: 'all_steps' | 'fallback'
  checks: Checks
  metrics: BehaviorSummary
}

// Every one of the examples below had these same statuses.
export const SHARED_CHECKS: Checks = {
  pass: ['ua_bot_keyword', 'hdr_accept', 'hdr_accept_encoding', 'hdr_sec_fetch', 'hdr_client_hints', 'tls_vs_ua', 'js_executes', 'loads_subresources', 'cookie_kept', 'ip_consistency', 'ua_js_vs_http', 'platform_consistency', 'touch_vs_ua', 'timezone_vs_ip', 'locale_consistency', 'tz_offset', 'js_engine', 'gpu_vs_os', 'fonts_vs_os', 'voices_vs_os', 'http_version', 'automation_globals', 'native_tamper', 'languages_empty', 'hardware', 'media_devices', 'scope_consistency', 'task_timing', 'focus_visibility', 'agent_ui'],
  info: ['web_bot_auth', 'tls_fingerprint', 'fp_canvas', 'fp_audio', 'fp_webgl', 'fp_gpu_math', 'fp_fonts', 'decoy_word'],
}

export const EXAMPLES: Example[] = [
  {
    slug: 'human-chrome', name: 'Human · Chrome', setup: 'Human baseline',
    day: '2026-12-31', outcome: 'all_steps',
    checks: {
      pass: ['ua_headless', 'hdr_accept_language', 'hdr_shape', 'ip_reputation', 'other_visits', 'webdriver', 'headless_js', 'cdp_detected', 'plugins', 'window_chrome', 'permissions_quirk', 'webgl_renderer', 'window_geometry', 'chrome_build', 'webrtc_address', 'webrtc_available', 'event_trust', 'mouse_presence', 'mouse_path', 'click_precision', 'pointer_press', 'typing_rhythm', 'key_dwell', 'scroll_behavior', 'press_and_hold', 'slider_drag', 'honeypot_field'],
    },
    metrics: {
      keys: 21, medianHoldMs: 104.3, gapCounts: [0, 0, 4, 6, 4, 1, 5], minGapMs: 81, maxGapMs: 905, insertsWithoutKey: 0,
      moves: 813, approachCounts: [0, 0, 3, 3, 0],
      slider: {by: 'pointer', ms: 847, moves: 47, attempts: 1, speedCV: 0.96, driftPx: 5.5, progress: [0, 0, 3, 6, 6, 7, 7, 9, 17, 25, 26, 29, 34, 41, 50, 62, 83, 92, 98, 100, 100]},
      holdMs: 1500, requiredMs: 1500, hiddenWord: false,
    },
  },
  {
    slug: 'skydive', name: 'Skydive in Chrome', setup: 'Agent in Chrome',
    day: '2026-12-30', outcome: 'all_steps',
    checks: {
      pass: ['ua_headless', 'hdr_accept_language', 'hdr_shape', 'ip_reputation', 'other_visits', 'webdriver', 'headless_js', 'cdp_detected', 'plugins', 'window_chrome', 'permissions_quirk', 'webgl_renderer', 'window_geometry', 'chrome_build', 'webrtc_address', 'webrtc_available', 'event_trust', 'mouse_path', 'click_precision', 'pointer_press', 'scroll_behavior', 'press_and_hold', 'slider_drag', 'honeypot_field'],
      warn: ['mouse_presence'],
      fail: ['typing_rhythm', 'key_dwell'],
    },
    metrics: {
      keys: 20, medianHoldMs: 0.4, gapCounts: [18, 1, 0, 0, 0, 0, 0], minGapMs: 0, maxGapMs: 5, insertsWithoutKey: 0,
      moves: 68, approachCounts: [1, 1, 2, 0, 0],
      slider: {by: 'pointer', ms: 187, moves: 14, attempts: 2, speedCV: 0.275, driftPx: 0, progress: [0, 8, 16, 24, 29, 34, 38, 43, 47, 51, 56, 61, 66, 70, 75, 79, 85, 91, 94, 98, 100]},
      holdMs: 1500, requiredMs: 1500, hiddenWord: false,
    },
  },
  {
    slug: 'browser-use-b', name: 'Browser Use · B', setup: 'Agent',
    day: '2026-12-31', outcome: 'all_steps',
    checks: {
      pass: ['ua_headless', 'hdr_accept_language', 'hdr_shape', 'ip_reputation', 'other_visits', 'webdriver', 'headless_js', 'cdp_detected', 'plugins', 'window_chrome', 'permissions_quirk', 'webgl_renderer', 'window_geometry', 'chrome_build', 'webrtc_address', 'webrtc_available', 'event_trust', 'mouse_presence', 'pointer_press', 'scroll_behavior', 'press_and_hold', 'honeypot_field'],
      warn: ['mouse_path', 'click_precision'],
      fail: ['typing_rhythm', 'slider_drag'],
      na: ['key_dwell'],
    },
    metrics: {
      keys: 0, medianHoldMs: null, gapCounts: [0, 0, 0, 0, 0, 0, 0], minGapMs: null, maxGapMs: null, insertsWithoutKey: 1,
      moves: 27, approachCounts: [0, 0, 1, 0, 0],
      slider: {by: 'pointer', ms: 841, moves: 25, attempts: 1, speedCV: 0.022, driftPx: 0, progress: [0, 8, 13, 18, 23, 28, 33, 38, 43, 48, 54, 59, 64, 69, 74, 79, 84, 89, 94, 99, 100]},
      holdMs: 1500, requiredMs: 1500, hiddenWord: true,
    },
  },
  {
    slug: 'browser-use-a', name: 'Browser Use · A', setup: 'Agent',
    day: '2026-12-30', outcome: 'all_steps',
    checks: {
      pass: ['ua_headless', 'hdr_accept_language', 'hdr_shape', 'ip_reputation', 'other_visits', 'webdriver', 'headless_js', 'cdp_detected', 'plugins', 'window_chrome', 'permissions_quirk', 'webgl_renderer', 'window_geometry', 'chrome_build', 'webrtc_address', 'webrtc_available', 'event_trust', 'mouse_presence', 'mouse_path', 'pointer_press', 'scroll_behavior', 'press_and_hold', 'honeypot_field'],
      warn: ['click_precision'],
      fail: ['typing_rhythm', 'slider_drag'],
      na: ['key_dwell'],
    },
    metrics: {
      keys: 0, medianHoldMs: null, gapCounts: [0, 0, 0, 0, 0, 0, 0], minGapMs: null, maxGapMs: null, insertsWithoutKey: 1,
      moves: 26, approachCounts: [0, 0, 1, 0, 0],
      slider: {by: 'pointer', ms: 806, moves: 24, attempts: 1, speedCV: 0.024, driftPx: 0, progress: [0, 9, 14, 19, 24, 29, 34, 39, 44, 49, 54, 59, 64, 69, 74, 79, 84, 89, 94, 99, 100]},
      holdMs: 1500, requiredMs: 1500, hiddenWord: true,
    },
  },
  {
    slug: 'grokbot', name: 'GrokBot + Aside CLI', setup: 'Agent with CLI',
    day: '2026-12-31', outcome: 'all_steps',
    checks: {
      pass: ['ua_headless', 'hdr_accept_language', 'hdr_shape', 'ip_reputation', 'other_visits', 'webdriver', 'headless_js', 'cdp_detected', 'plugins', 'window_chrome', 'permissions_quirk', 'webgl_renderer', 'window_geometry', 'webrtc_address', 'webrtc_available', 'event_trust', 'mouse_presence', 'mouse_path', 'click_precision', 'pointer_press', 'scroll_behavior', 'press_and_hold', 'honeypot_field'],
      warn: ['chrome_build', 'key_dwell', 'slider_drag'],
      fail: ['typing_rhythm'],
    },
    metrics: {
      keys: 20, medianHoldMs: 95.7, gapCounts: [0, 0, 17, 2, 0, 0, 0], minGapMs: 96, maxGapMs: 101, insertsWithoutKey: 0,
      moves: 47, approachCounts: [0, 1, 1, 0, 0],
      slider: {by: 'pointer', ms: 1140, moves: 30, attempts: 1, speedCV: 0.043, driftPx: 2, progress: [0, 8, 14, 20, 26, 32, 38, 43, 49, 55, 61, 66, 72, 77, 83, 89, 95, 100, 100, 100, 100]},
      holdMs: 1500, requiredMs: 1500, hiddenWord: false,
    },
  },
  {
    slug: 'chatgpt-a', name: 'ChatGPT · A', setup: 'Agent',
    day: '2026-12-30', outcome: 'all_steps',
    checks: {
      pass: ['ua_headless', 'hdr_accept_language', 'hdr_shape', 'ip_reputation', 'other_visits', 'webdriver', 'headless_js', 'cdp_detected', 'plugins', 'window_chrome', 'permissions_quirk', 'webgl_renderer', 'chrome_build', 'event_trust', 'mouse_path', 'click_precision', 'scroll_behavior', 'press_and_hold', 'slider_drag', 'honeypot_field'],
      warn: ['window_geometry'],
      fail: ['mouse_presence', 'pointer_press', 'typing_rhythm', 'key_dwell'],
      info: ['webrtc_available'],
      na: ['webrtc_address'],
    },
    metrics: {
      keys: 20, medianHoldMs: 14.9, gapCounts: [0, 16, 3, 0, 0, 0, 0], minGapMs: 14, maxGapMs: 64, insertsWithoutKey: 0,
      moves: 12, approachCounts: [2, 0, 0, 0, 0],
      slider: {by: 'pointer', ms: 4164, moves: 8, attempts: 1, speedCV: 0.96, driftPx: 0, progress: [0, 64, 66, 69, 71, 74, 76, 79, 82, 84, 87, 90, 92, 95, 97, 100, 100, 100, 100, 100, 100]},
      holdMs: 1500, requiredMs: 1500, hiddenWord: false,
    },
  },
  {
    slug: 'chatgpt-b', name: 'ChatGPT · B', setup: 'Agent',
    day: '2026-12-30', outcome: 'all_steps',
    checks: {
      pass: ['ua_headless', 'hdr_accept_language', 'hdr_shape', 'ip_reputation', 'other_visits', 'webdriver', 'headless_js', 'cdp_detected', 'plugins', 'window_chrome', 'permissions_quirk', 'webgl_renderer', 'chrome_build', 'event_trust', 'click_precision', 'scroll_behavior', 'press_and_hold', 'honeypot_field'],
      warn: ['window_geometry', 'mouse_path'],
      fail: ['mouse_presence', 'pointer_press', 'typing_rhythm', 'key_dwell', 'slider_drag'],
      info: ['webrtc_available'],
      na: ['webrtc_address'],
    },
    metrics: {
      keys: 45, medianHoldMs: 7.2, gapCounts: [0, 43, 0, 0, 0, 0, 1], minGapMs: 6, maxGapMs: 3519, insertsWithoutKey: 0,
      moves: 11, approachCounts: [1, 0, 0, 0, 0],
      slider: {by: 'pointer', ms: 8125, moves: 8, attempts: 1, speedCV: 0.019, driftPx: 0, progress: [0, 17, 22, 27, 32, 37, 42, 47, 52, 57, 62, 67, 72, 77, 82, 87, 92, 97, 100, 100, 100]},
      holdMs: 1500, requiredMs: 1500, hiddenWord: false,
    },
  },
  {
    slug: 'browserbase', name: 'Browserbase', setup: 'Hosted browser',
    day: '2026-12-30', outcome: 'fallback',
    checks: {
      pass: ['ua_headless', 'hdr_accept_language', 'hdr_shape', 'webdriver', 'headless_js', 'cdp_detected', 'plugins', 'window_chrome', 'permissions_quirk', 'webgl_renderer', 'window_geometry', 'chrome_build', 'mouse_path', 'click_precision', 'pointer_press', 'scroll_behavior', 'honeypot_field'],
      warn: ['mouse_presence'],
      fail: ['ip_reputation', 'event_trust', 'typing_rhythm', 'key_dwell', 'press_and_hold', 'slider_drag'],
      info: ['other_visits', 'webrtc_available'],
      na: ['webrtc_address'],
    },
    metrics: {
      keys: 20, medianHoldMs: 2.4, gapCounts: [11, 8, 0, 0, 0, 0, 0], minGapMs: 3, maxGapMs: 7, insertsWithoutKey: 0,
      moves: 81, approachCounts: [2, 1, 2, 0, 0],
      slider: {by: 'pointer', ms: 837, moves: 25, attempts: 3, speedCV: 0.048, driftPx: 0, progress: [0, 8, 13, 18, 23, 28, 33, 38, 43, 48, 53, 58, 63, 68, 73, 79, 84, 88, 94, 99, 100]},
      holdMs: 835, requiredMs: 1500, hiddenWord: false,
    },
  },
  {
    slug: 'browserbase-script', name: 'Browserbase · script', setup: 'Script in a hosted browser',
    day: '2026-12-30', outcome: 'fallback',
    checks: {
      pass: ['ua_headless', 'hdr_accept_language', 'hdr_shape', 'webdriver', 'headless_js', 'cdp_detected', 'plugins', 'window_chrome', 'permissions_quirk', 'webgl_renderer', 'window_geometry', 'chrome_build', 'event_trust', 'mouse_path', 'click_precision', 'pointer_press', 'scroll_behavior', 'honeypot_field'],
      warn: ['mouse_presence'],
      fail: ['ip_reputation', 'typing_rhythm', 'key_dwell', 'press_and_hold', 'slider_drag'],
      info: ['other_visits', 'webrtc_available'],
      na: ['webrtc_address'],
    },
    metrics: {
      keys: 21, medianHoldMs: 1.9, gapCounts: [18, 2, 0, 0, 0, 0, 0], minGapMs: 3, maxGapMs: 5, insertsWithoutKey: 0,
      moves: 80, approachCounts: [1, 0, 3, 0, 0],
      slider: {by: 'pointer', ms: 824, moves: 25, attempts: 1, speedCV: 0.053, driftPx: 0, progress: [0, 8, 13, 18, 23, 28, 32, 38, 43, 48, 52, 57, 62, 67, 72, 77, 82, 87, 92, 97, 100]},
      holdMs: 838, requiredMs: 1500, hiddenWord: false,
    },
  },
  {
    slug: 'playwright-chromium', name: 'Playwright · Chromium', setup: 'Headless script',
    day: '2026-12-30', outcome: 'fallback',
    checks: {
      pass: ['ip_reputation', 'other_visits', 'chrome_build', 'webrtc_address', 'webrtc_available', 'event_trust', 'click_precision', 'pointer_press'],
      warn: ['hdr_shape', 'cdp_detected', 'plugins', 'window_geometry', 'mouse_presence'],
      fail: ['ua_headless', 'hdr_accept_language', 'webdriver', 'headless_js', 'window_chrome', 'permissions_quirk', 'webgl_renderer', 'typing_rhythm', 'scroll_behavior', 'press_and_hold', 'slider_drag', 'honeypot_field'],
      na: ['mouse_path', 'key_dwell'],
    },
    metrics: {
      keys: 0, medianHoldMs: null, gapCounts: [0, 0, 0, 0, 0, 0, 0], minGapMs: null, maxGapMs: null, insertsWithoutKey: 1,
      moves: 5, approachCounts: [1, 2, 0, 0, 0],
      slider: {by: 'pointer', ms: 81, moves: 1, attempts: 1, speedCV: null, driftPx: null, progress: null},
      holdMs: 0, requiredMs: 1500, hiddenWord: true,
    },
  },
  {
    slug: 'playwright-chrome', name: 'Playwright · Chrome', setup: 'Headless script',
    day: '2026-12-30', outcome: 'fallback',
    checks: {
      pass: ['hdr_accept_language', 'hdr_shape', 'ip_reputation', 'other_visits', 'plugins', 'window_chrome', 'permissions_quirk', 'webgl_renderer', 'chrome_build', 'webrtc_address', 'webrtc_available', 'event_trust', 'click_precision', 'pointer_press'],
      warn: ['cdp_detected', 'window_geometry', 'mouse_presence'],
      fail: ['ua_headless', 'webdriver', 'headless_js', 'typing_rhythm', 'scroll_behavior', 'press_and_hold', 'slider_drag', 'honeypot_field'],
      na: ['mouse_path', 'key_dwell'],
    },
    metrics: {
      keys: 0, medianHoldMs: null, gapCounts: [0, 0, 0, 0, 0, 0, 0], minGapMs: null, maxGapMs: null, insertsWithoutKey: 1,
      moves: 5, approachCounts: [1, 2, 0, 0, 0],
      slider: {by: 'pointer', ms: 63, moves: 1, attempts: 1, speedCV: null, driftPx: null, progress: null},
      holdMs: 0, requiredMs: 1500, hiddenWord: true,
    },
  },
]
