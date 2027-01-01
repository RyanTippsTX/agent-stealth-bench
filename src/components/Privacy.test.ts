import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SCORED_SIGNAL_COUNT, SIGNALS_BY_ID, isScoredCheck } from '~/lib/signals'
import { request } from '~/lib/signals/test-fixtures'
import { shownWords } from '~/lib/task-phrase'
import { Route as Task } from '~/routes/r.$token'
import { Route as Signals } from '~/routes/signals'
import { Route as Fingerprint } from '~/routes/fingerprint'
import { Route as Privacy } from '~/routes/privacy'

// Exercise the server-rendered pages with fixture data. No actual requests or router navigation.
vi.mock('~/server/demo.functions', () => ({ loadDemoPage: vi.fn(), loadFingerprintPage: vi.fn(), demoBeacon: vi.fn() }))
vi.mock('~/server/run.functions', () => ({ loadRunPage: vi.fn() }))
vi.mock('~/components/SiteHeader', () => ({ SiteHeader: () => null, SiteFooter: () => null }))
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  Link: ({ children }: { children: ReactNode }) => children,
}))

afterEach(() => vi.restoreAllMocks())

function taskHtml(status: string) {
  const data = {
    token: 'a'.repeat(36), visit: 'b'.repeat(12), origin: 'https://example.invalid',
    words: shownWords('AMBER FALCON RIDGE 42'), status,
  }
  vi.spyOn(Task, 'useLoaderData').mockReturnValue(data)
  return renderToStaticMarkup(createElement(Task.options.component!))
}

describe('privacy disclosures before interaction', () => {
  it('does not preload routes that record visits or query IPs on a link hover', () => {
    for (const route of [Task, Signals, Fingerprint]) expect(route.options.preload).toBe(false)
  })

  it('explains collection before the plain task form and keeps the optional control outside it', () => {
    const html = taskHtml('started')
    const [intro, form] = html.split('<form')
    expect(intro).toContain('run creator')
    expect(intro).toContain('IP address')
    expect(intro).toContain('typing rhythm')
    expect(intro).toContain('href="/privacy"')
    expect(intro).toContain('Google and Cloudflare')
    expect(intro).toContain('data-webrtc-state="off"')
    expect(intro).toMatch(/<button type="button"[^>]+data-webrtc-opt-in[^>]+disabled/)
    expect(form).not.toContain('data-webrtc-opt-in')
    expect(form).toContain('method="post"')
    expect(form).toContain('id="fallback-link"')
    expect(form.indexOf('id="task-code-input"')).toBeLessThan(form.indexOf('id="task-slider-handle"'))
    expect(form.indexOf('id="task-slider-handle"')).toBeLessThan(form.indexOf('id="submit-button"'))
    expect(html).not.toMatch(/stealth score|no personal data/i)
  })

  it.each(['completed', 'timed_out'])('keeps a %s task free of probes, tracking pixels and submission controls', (status) => {
    const html = taskHtml(status)
    expect(html).not.toMatch(/data-webrtc-opt-in|\/api\/px\/|<form/)
  })

  it('leads with the playground, leaves WebRTC off and reports only checks that actually scored', () => {
    vi.spyOn(Signals, 'useLoaderData').mockReturnValue({ page: request(), code: 'ABC123', servedAt: Date.now() })
    const html = renderToStaticMarkup(createElement(Signals.options.component!))
    expect(html).toContain('data-webrtc-state="off"')
    expect(html).toMatch(/data-signal="webrtc_address" data-status="na"/)
    expect(html).toMatch(/data-signal="webrtc_available" data-status="na"/)
    const counted = Array.from(html.matchAll(/data-signal="([^"]+)" data-status="(pass|warn|fail)"/g))
      .filter(([, id]) => isScoredCheck(SIGNALS_BY_ID[id]))
    expect(counted.length).toBeGreaterThan(0)
    expect(html).toContain(`${counted.length} of ${SCORED_SIGNAL_COUNT} checks scored`)
    expect(html.indexOf('id="playground"')).toBeLessThan(html.indexOf('data-result-panel'))
    expect(html.indexOf('Observed signals')).toBeLessThan(html.indexOf('Experimental Stealth Score'))
    expect(html).not.toMatch(/you look like a person|nothing on this page is saved/i)
  })

  it('discloses sensitive comparison fragments and IP caching before the fingerprint demo loads', () => {
    vi.spyOn(Fingerprint, 'useLoaderData').mockReturnValue({ ip: null })
    const html = renderToStaticMarkup(createElement(Fingerprint.options.component!))
    expect(html).toContain('Anyone with the link')
    expect(html).toContain('may cache the IP lookup')
    expect(html).toContain('href="/privacy"')
    expect(html).not.toMatch(/same in every browser|same device|nothing is stored/i)
  })

  it('keeps the privacy page public and distinguishes reuse, retention and deletion', () => {
    expect(Privacy.options.loader).toBeUndefined()
    const html = renderToStaticMarkup(createElement(Privacy.options.component!))
    for (const detail of ['asb_user', '400 days', '24 hours', 'six hours', 'seven days', 'no automatic purge', 'ipapi.is', 'WebRTC', 'Google and Cloudflare', 'Supabase', 'Vercel', 'delete a run']) {
      expect(html).toContain(detail)
    }
    expect(html).toContain('whether you requested the check')
    expect(html).toContain('that service receives the link')
    expect(html).not.toContain('Google Fonts')
  })
})
