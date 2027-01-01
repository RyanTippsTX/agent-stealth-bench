import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SignalExplainer, weightTier } from '~/components/SignalExplainer'
import { SIGNALS, SIGNALS_BY_ID, isScoredCheck } from './index'
import { SIGNAL_BASIS } from './basis'

describe('interpreting a reading', () => {
  it('has a reviewed basis, alternative causes and a source for each registered signal', () => {
    expect(Object.keys(SIGNAL_BASIS).sort()).toEqual(SIGNALS.map((s) => s.id).sort())
    for (const def of SIGNALS) {
      const basis = SIGNAL_BASIS[def.id]
      expect(['Measured', 'Source', 'Untested'], def.id).toContain(basis.kind)
      expect(basis.note.trim().length, def.id).toBeGreaterThan(20)
      expect(new URL(basis.reference.url).protocol, def.id).toBe('https:')
      expect(def.otherCauses.trim().length, def.id).toBeGreaterThan(20)
      const html = renderToStaticMarkup(createElement(SignalExplainer, { def }))
      expect(html, def.id).toContain('What else could cause this?')
      expect(html, def.id).toContain(`data-basis="${basis.kind}"`)
      expect(html, def.id).toContain(`href="${basis.reference.url}"`)
      expect(html, def.id).toContain('rel="noopener noreferrer"')
      expect(html, def.id).not.toMatch(/data-workaround|How agents get around it|conclusive|Checked by:/i)
      expect(html.includes('data-how-much="Not scored"'), def.id).toBe(!isScoredCheck(def))
    }
  })

  it('states which parts were tested and avoids treating source material as validation', () => {
    expect(SIGNAL_BASIS.web_bot_auth.kind).toBe('Untested')
    expect(SIGNAL_BASIS.chrome_build.kind).toBe('Source')
    expect(SIGNAL_BASIS.webrtc_address.note).toContain('sample addresses')
    expect(SIGNAL_BASIS.gpu_vs_os.note).toContain('sample data')
    expect(SIGNAL_BASIS.slider_drag.note).toContain('scripted drags')
  })

  it('describes cumulative rule sets and actual flag points, including an unscored declaration', () => {
    expect(weightTier(SIGNALS_BY_ID.web_bot_auth).tier).toBe('Not scored')
    expect(weightTier(SIGNALS_BY_ID.webdriver).detail).toContain('Core rule set')
    expect(weightTier(SIGNALS_BY_ID.ip_reputation).detail).toContain('Extended rule set')
    expect(weightTier(SIGNALS_BY_ID.typing_rhythm).detail).toContain('Full rule set')
    expect(weightTier(SIGNALS_BY_ID.typing_rhythm).detail).toContain('1.5 points')
    expect(weightTier(SIGNALS_BY_ID.task_timing).detail).toContain('other flags')
  })

  it('explains optional WebRTC and only describes flags that the check can return', () => {
    const address = weightTier(SIGNALS_BY_ID.webrtc_address).detail
    expect(address).toContain('A warning adds 1.5 points.')
    expect(address).toContain('other flags')
    expect(address).not.toContain('failure')
    expect(weightTier(SIGNALS_BY_ID.press_and_hold).detail).not.toContain('warning')
    expect(weightTier(SIGNALS_BY_ID.slider_drag).detail).toMatch(/failure adds 4 points.*warning adds 2 points/)
    for (const id of ['webrtc_address', 'webrtc_available']) {
      expect(SIGNALS_BY_ID[id].how).toContain('If you opt in')
      expect(SIGNALS_BY_ID[id].how).toContain('Skipping')
    }
  })

  it('keeps the observed evidence between the explanation and possible alternatives', () => {
    const html = renderToStaticMarkup(createElement(SignalExplainer, {
      def: SIGNALS_BY_ID.slider_drag,
      showTitle: false,
      evidence: createElement('div', { 'data-evidence-box': '' }, 'Key presses'),
    }))
    expect(html).not.toContain('data-signal-title')
    expect(html).toMatch(/data-what-this-is.*data-evidence-box.*Key presses.*data-other-causes.*data-basis.*data-how-much/)
  })
})
