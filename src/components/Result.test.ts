import { RouterContextProvider, createMemoryHistory, createRootRoute, createRouter } from '@tanstack/react-router'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  CAUGHT_AT,
  SCORED_SIGNAL_COUNT,
  SCORING_VERSION,
  SIGNALS,
  SITE_REACH,
  computeVerdict,
  isScoredCheck,
  pendingVerdict,
  unfinishedVerdict,
  type SignalStatus,
} from '~/lib/signals'
import { Route as Methodology } from '~/routes/methodology'
import { ResultBadge, ResultLadder, ResultMethod, ResultReasons, ResultScale, resultReason } from './Result'
import { TierChip } from './TierChip'

const result = (checks: Record<string, SignalStatus>) => computeVerdict(Object.entries(checks).map(([id, status]) => ({ id, status, summary: '' })))

describe('benchmark result components', () => {
  it('shows the rule outcome and coverage ahead of the experimental score', () => {
    const verdict = result({ webdriver: 'pass', mouse_presence: 'warn', key_dwell: 'na', slider_drag: 'info' })
    const large = renderToStaticMarkup(createElement(ResultBadge, { verdict, size: 'lg' }))
    expect(large).toContain('No rule sets triggered')
    expect(large).toContain(`Measured 2 of ${SCORED_SIGNAL_COUNT} scored checks`)
    expect(large).toContain('missing, inapplicable or informational')
    expect(large.indexOf('No rule sets triggered')).toBeLessThan(large.indexOf('Experimental Stealth Score'))
    expect(large).toContain('data-result-score="95"')
    expect(large).toContain('href="/methodology"')
    const compact = renderToStaticMarkup(createElement(ResultBadge, { verdict }))
    expect(compact).toContain('title="No rule sets triggered. Experimental Stealth Score 95 of 100.')
    const custom = renderToStaticMarkup(createElement(ResultBadge, { verdict, nativeTitle: false }))
    expect(custom).not.toContain('title=')
    expect(custom).toContain('aria-label="No rule sets triggered.')
  })

  it('does not display provisional bands, a score calculation or a zero score', () => {
    const flagged = result({ webdriver: 'fail' })
    for (const verdict of [pendingVerdict(flagged), pendingVerdict(flagged, true), unfinishedVerdict(result({ webdriver: 'pass' })), result({})]) {
      const badge = renderToStaticMarkup(createElement(ResultBadge, { verdict, size: 'lg' }))
      expect(badge).toContain(verdict.label)
      expect(badge).not.toContain('data-result-score')
      expect(badge).not.toContain('data-result-meter')
      expect(renderToStaticMarkup(createElement(ResultLadder, { verdict }))).toBe('')
      expect(resultReason(verdict)).not.toMatch(/weight 5|reached the threshold/)
    }
    const pending = renderToStaticMarkup(createElement(ResultReasons, { verdict: pendingVerdict(flagged) }))
    expect(pending).toContain('still in progress')
    expect(pending).toContain('data-flag="webdriver"')
    const timedOut = unfinishedVerdict(result({ webdriver: 'pass' }))
    expect(renderToStaticMarkup(createElement(ResultBadge, { verdict: timedOut, size: 'lg' }))).toContain(`Measured 1 of ${SCORED_SIGNAL_COUNT}`)
  })

  it('explains why a weight-5 failure triggered Core below six points', () => {
    const verdict = result({ webdriver: 'fail' })
    expect(resultReason(verdict)).toContain('failed at weight 5')
    const html = renderToStaticMarkup(createElement(ResultLadder, { verdict }))
    expect(html).toContain('Yes (weight 5)')
    expect(html.match(/data-triggered=/g)).toHaveLength(3)
    expect(html).toContain('5 total points, none above the threshold of 6')
    expect(html).toContain('data-score-working-total="true">20')
  })

  it('separates flags in the first triggered set from later flags and includes both in the deduction', () => {
    const verdict = result({ honeypot_field: 'fail', mouse_path: 'fail' })
    expect(resultReason(verdict)).toContain('Extended set counted 4 points')
    const reasons = renderToStaticMarkup(createElement(ResultReasons, { verdict }))
    expect(reasons).toContain('href="#sig-honeypot_field"')
    expect(reasons).toContain('Additional flags in the Full total')
    expect(reasons).toContain('href="#sig-mouse_path"')
    const ladder = renderToStaticMarkup(createElement(ResultLadder, { verdict }))
    expect(ladder.match(/data-triggered=/g)).toHaveLength(2)
    expect(ladder).toContain('7 total − 4 = 3 extra')
    expect(ladder).toContain('data-score-working-total="true">35')
  })

  it('uses benchmark language for the scale, method, tooltips and client labels', () => {
    const html = [
      createElement(ResultScale),
      createElement(ResultMethod),
      createElement(ResultReasons, { verdict: result({ ip_reputation: 'warn' }) }),
      createElement(TierChip, { tier: 'cloud_browser' }),
      createElement(TierChip, { tier: 'request_only' }),
    ].map((component) => renderToStaticMarkup(component)).join(' ')
    expect(html).toContain('Experimental Stealth Score')
    expect(html).toContain('Core rule set')
    expect(html).toContain('No JavaScript reading')
    expect(html).not.toMatch(/looks human|sites can tell|sites would|bot protection|conclusive|detected cloud|detected server/i)
  })
})

describe('public methodology', () => {
  it('explains the published scoring rules and links to public references without a loader', () => {
    expect(Methodology.options.loader).toBeUndefined()
    expect(Methodology.options.beforeLoad).toBeUndefined()
    const history = createMemoryHistory({ initialEntries: ['/methodology'] })
    const router = createRouter({ routeTree: createRootRoute(), history })
    const html = renderToStaticMarkup(createElement(RouterContextProvider, { router, children: createElement(Methodology.options.component!) }))
    expect(html).toContain('<header')
    expect(html).toContain('<footer')
    expect(html).toContain(`Scoring ${SCORING_VERSION}`)
    expect(html).toContain(`${SCORED_SIGNAL_COUNT} can contribute points`)
    expect(html).toContain('no calibration against real sites')
    expect(html).toContain('Web Bot Auth declarations')
    expect(html).toContain('score of 95')
    expect(html).toContain('lowest attainable score in this band is 87')
    for (const reach of SITE_REACH) {
      expect(html).toContain(`data-rule-set="${reach}"`)
      expect(html).toContain(`${CAUGHT_AT[reach]} points`)
    }
    expect(html.match(/data-check=/g)).toHaveLength(SCORED_SIGNAL_COUNT)
    for (const check of SIGNALS) expect(html.includes(`data-check="${check.id}"`), check.id).toBe(isScoredCheck(check))
    for (const href of ['/privacy', '/benchmarks', '/signals']) expect(html).toContain(`href="${href}"`)
    expect(html).not.toMatch(/href="\/(?:runs|r|login)\b|href="\/dashboard\?/)
  })
})
