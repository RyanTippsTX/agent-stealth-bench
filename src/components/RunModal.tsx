import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { PromptBox, VisitStatus, copyText } from './PromptCard'
import { RunFields, SaveStatus, useRunFields } from './RunFields'
import { runUrl } from '~/lib/prompt'
import { isLive } from '~/lib/run-progress'
import type { DashboardRun } from '~/server/data.functions'

/**
 * One run, large: its prompt (to copy into an AI, or just read when testing yourself), its unique
 * URL, and its title and notes. Opened right after a run is created, and from "Edit" on the
 * dashboard. Closing saves unsaved edits.
 */
export function RunModal({ run, origin, isNew, onClose }: { run: DashboardRun; origin: string; isNew: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const f = useRunFields(run)
  const url = runUrl(origin, run.token)
  const [linkCopied, setLinkCopied] = useState(false)
  const state = run.analysis.progress.state

  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])

  async function close() {
    if (!(await f.flush())) return
    ref.current?.close()
    onClose()
  }

  return (
    <dialog
      ref={ref}
      data-run-modal={run.id}
      aria-labelledby="run-modal-title"
      onCancel={(e) => {
        e.preventDefault()
        void close()
      }}
      className="m-0 mt-auto w-full max-w-none max-h-[92dvh] rounded-t-2xl border border-ink-700 bg-ink-900 p-0 text-ink-100 shadow-2xl backdrop:bg-ink-950/70 backdrop:backdrop-blur-sm sm:m-auto sm:max-w-3xl sm:rounded-2xl"
    >
      <div className="flex max-h-[92dvh] flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-ink-800 px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-signal">{isNew ? 'Your run is ready' : 'Run'}</p>
            <h2 id="run-modal-title" className="mt-1 truncate font-display text-2xl font-semibold" data-run-modal-title>
              {f.title.trim() || f.placeholder}
            </h2>
          </div>
          <button type="button" className="btn-danger -mr-2 h-9 w-9 shrink-0 p-0" aria-label="Close" onClick={() => void close()}>
            ✕
          </button>
        </div>

        <div className="space-y-6 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
          <section>
            <h3 className="font-display text-lg font-semibold">Prompt</h3>
            <p className="mt-1 mb-3 text-sm text-ink-400">
              Copy it into your AI agent. Testing yourself? Read it, then open the link below.
            </p>
            <PromptBox prompt={run.prompt} primary />
          </section>

          <section>
            <h3 className="font-display text-lg font-semibold">Run URL</h3>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <a href={url} target="_blank" rel="noopener" className="min-w-0 break-all font-mono text-sm text-signal hover:underline" data-run-url>
                {url}
              </a>
              <button
                type="button"
                className="btn-ghost py-1.5"
                data-copy-url
                onClick={async () => {
                  if (await copyText(url)) {
                    setLinkCopied(true)
                    setTimeout(() => setLinkCopied(false), 2000)
                  }
                }}
              >
                {linkCopied ? '✓ Copied' : 'Copy link'}
              </button>
            </div>
            <div className="mt-2">
              <VisitStatus state={state} live={isLive(state, run.created_at)} />
            </div>
          </section>

          <section className="border-t border-ink-800 pt-5">
            <p className="mb-3 text-sm text-ink-400">Optional. You can fill these in now or later from Your runs.</p>
            <RunFields f={f} idPrefix="modal" />
          </section>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ink-800 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
          <Link to="/runs/$runId" params={{ runId: run.id }} className="text-sm text-signal hover:underline">
            Results →
          </Link>
          <div className="flex items-center gap-3">
            <SaveStatus f={f} />
            <button type="button" className="btn-primary" data-run-modal-done disabled={f.state === 'saving'} onClick={() => void close()}>
              Done
            </button>
          </div>
        </div>
      </div>
    </dialog>
  )
}
