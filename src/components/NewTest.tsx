import { useState } from 'react'
import { useStartTest, type Draft } from '~/hooks/useStartTest'
import { pathOf, type TestPath } from '~/lib/suggestions'
import { LabelFields } from './Labels'

/** "Who's taking the test?" Choosing a path creates one run; opening this creates nothing. */
export function NewTestChooser({ onCancel }: { onCancel?: () => void }) {
  const { start, busy, error } = useStartTest()
  return (
    <section className="card p-5 sm:p-6" data-new-test>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold">Who's taking the test?</h2>
          <p className="mt-1 text-sm text-ink-400">You and your AI do the same task, so you can compare what the website observes.</p>
        </div>
        {onCancel && (
          <button className="text-sm text-ink-400 hover:text-ink-100" onClick={onCancel} aria-label="Close">
            ✕
          </button>
        )}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <PathButton
          path="ai"
          primary
          title="Test my AI"
          blurb="Get a prompt to paste into your AI. No setup needed."
          busy={busy === 'ai'}
          disabled={!!busy}
          onClick={() => start('ai')}
        />
        <PathButton
          path="myself"
          title="Test myself"
          blurb="Do the same task in this browser, as a human baseline."
          busy={busy === 'myself'}
          disabled={!!busy}
          onClick={() => start('myself')}
        />
      </div>
      {error && <p className="mt-3 text-sm text-fail" role="alert">{error}</p>}
    </section>
  )
}

function PathButton(props: { path: TestPath; title: string; blurb: string; primary?: boolean; busy: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      data-start-path={props.path}
      disabled={props.disabled}
      onClick={props.onClick}
      className={`rounded-xl border p-4 text-left transition-colors disabled:opacity-60 ${props.primary ? 'border-signal/60 bg-signal/10 hover:bg-signal/15' : 'border-ink-700 bg-ink-950/40 hover:bg-ink-800'}`}
    >
      <div className={`font-display text-lg font-semibold ${props.primary ? 'text-signal' : 'text-ink-100'}`}>{props.busy ? 'Starting…' : props.title}</div>
      <div className="mt-1 text-sm text-ink-400">{props.blurb}</div>
    </button>
  )
}

/**
 * Duplicate & edit: the labels of an existing setup as an editable draft. Starting it creates a
 * separate setup with a fresh run; the original is not touched.
 */
export function DuplicateDraft({ from, products, onCancel }: { from: { name: string; agent: string | null; tool: string | null }; products: string[]; onCancel: () => void }) {
  const path = pathOf(from)
  const [draft, setDraft] = useState<Draft>(path === 'myself' ? { name: `${from.name} (copy)` } : { agent: from.agent ?? '', tool: from.tool ?? '' })
  const { start, busy, error } = useStartTest()
  return (
    <section className="card border-signal/40 p-5 sm:p-6" data-duplicate-draft>
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-wider text-signal">Duplicate & edit</p>
          <h2 className="mt-1 font-display text-lg font-semibold">New setup based on “{from.name}”</h2>
          <p className="mt-1 text-sm text-ink-400">Change what you like. Starting creates a separate row with a fresh run; the original stays as it is.</p>
        </div>
        <button className="text-sm text-ink-400 hover:text-ink-100" onClick={onCancel} aria-label="Cancel">
          ✕
        </button>
      </div>
      <div className="mt-4">
        <LabelFields path={path} value={draft} onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))} products={products} idPrefix="dup" />
      </div>
      <div className="mt-4 flex items-center gap-3">
        <button className="btn-primary" data-start-duplicate disabled={!!busy} onClick={() => start(path, draft)}>
          {busy ? 'Starting…' : 'Start test'}
        </button>
        <button className="btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
      {error && <p className="mt-3 text-sm text-fail" role="alert">{error}</p>}
    </section>
  )
}
